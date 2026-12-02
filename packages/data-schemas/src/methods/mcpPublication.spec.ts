import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { PermissionBits, PrincipalType, ResourceType } from 'librechat-data-provider';
import type { MCPOptions } from 'librechat-data-provider';
import { migrateMCPPublicationIndex, pendingPublicationIndex } from '~/migrations/mcpPublications';
import { createMCPPublicationMethods } from './mcpPublication';
import { tenantStorage } from '~/config/tenantContext';
import { createModels } from '~/models';
import { createMethods } from './index';

let mongo: MongoMemoryReplSet;
let deps: ReturnType<typeof createMethods>;
let methods: ReturnType<typeof createMCPPublicationMethods>;
const tenant = 'review-tenant';
const config = {
  title: 'Saved configuration',
  type: 'sse' as const,
  url: 'https://example.test/mcp',
};

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  createModels(mongoose);
  deps = createMethods(mongoose);
  methods = createMCPPublicationMethods(mongoose, deps);
  await deps.seedDefaultRoles();
}, 60_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

afterEach(() => jest.restoreAllMocks());

it.each([false, true])(
  'switches the legacy unique index with an alternate pending index present: %s',
  async (alternate) => {
    const conn = mongoose.connection.useDb(`mcp-publication-index-${alternate}`);
    const collection = conn.db!.collection('mcppublications');
    const source = new mongoose.Types.ObjectId();
    const { insertedId } = await collection.insertOne({
      source,
      tenantId: tenant,
      status: 'approved',
    });
    await collection.createIndex(
      { source: 1, tenantId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: { $in: ['pending', 'approved'] } },
      },
    );
    if (alternate) {
      await collection.createIndex(
        { tenantId: 1, source: 1 },
        { unique: true, partialFilterExpression: { status: 'pending' } },
      );
    }
    const before = await collection.indexes();
    await expect(migrateMCPPublicationIndex(conn, { dryRun: true })).resolves.toEqual({
      pendingIndex: false,
      legacyIndex: true,
    });
    expect(await collection.indexes()).toEqual(before);
    const result = { pendingIndex: true, legacyIndex: false };
    await expect(migrateMCPPublicationIndex(conn)).resolves.toEqual(result);
    expect((await collection.indexes()).map((index) => index.name)).toEqual([
      '_id_',
      pendingPublicationIndex.options.name,
    ]);
    await collection.insertOne({ source, tenantId: tenant, status: 'pending' });
    await expect(
      collection.insertOne({ source, tenantId: tenant, status: 'pending' }),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(migrateMCPPublicationIndex(conn)).resolves.toEqual(result);
    expect(await collection.countDocuments({ source })).toBe(2);
    expect(await collection.findOne({ _id: insertedId })).toMatchObject({ status: 'approved' });
  },
);

it('protects pending applications while retrying a partially completed index replacement', async () => {
  const conn = mongoose.connection.useDb('mcp-publication-index-retry');
  const db = conn.db!;
  const collection = db.collection('mcppublications');
  const source = new mongoose.Types.ObjectId();
  const pending = { source, tenantId: tenant, status: 'pending' };
  await collection.insertOne({ ...pending });
  await collection.createIndex(
    { tenantId: 1, source: 1 },
    { unique: true, partialFilterExpression: { status: 'pending' } },
  );
  jest.spyOn(db, 'collection').mockReturnValue(collection);
  const create = collection.createIndex.bind(collection);
  const build = jest.spyOn(collection, 'createIndex').mockImplementation((key, options) => {
    if (options?.name === pendingPublicationIndex.options.name) {
      return Promise.reject(new Error('Index creation interrupted'));
    }
    return create(key, options);
  });

  await expect(migrateMCPPublicationIndex(conn)).rejects.toThrow('Index creation interrupted');
  await expect(collection.insertOne({ ...pending })).rejects.toMatchObject({
    code: 11000,
    keyPattern: { source: 1, tenantId: 1 },
  });
  build.mockRestore();
  await expect(migrateMCPPublicationIndex(conn)).resolves.toEqual({
    pendingIndex: true,
    legacyIndex: false,
  });
  expect((await collection.indexes()).map((index) => index.name)).toEqual([
    '_id_',
    pendingPublicationIndex.options.name,
  ]);
});

it('scopes publication requests, preserves the snapshot, and serializes pending requests', async () => {
  const servers = mongoose.models.MCPServer;
  const publisher = String(new mongoose.Types.ObjectId());
  const tenantId = 'tenant-a';
  const config = { type: 'sse' as const, url: 'https://example.test/mcp' };
  const server = await tenantStorage.run({ tenantId }, async () =>
    servers.create({ config, author: publisher, serverName: 'example' }),
  );
  const scope = { source: String(server._id), publisher, tenantId };
  const snapshot = await tenantStorage.run({ tenantId }, async () => {
    expect(
      await methods.findMCPPublicationSource({ ...scope, publisher: String(server._id) }),
    ).toBeNull();
    return methods.findMCPPublicationSource(scope);
  });
  expect(
    await tenantStorage.run({ tenantId: 'tenant-b' }, async () =>
      methods.findMCPPublicationSource({ ...scope, tenantId: 'tenant-b' }),
    ),
  ).toBeNull();
  if (!snapshot) {
    throw new Error('Expected an owned MCP server');
  }

  const results = await Promise.all([
    methods.submitMCPPublication(scope, snapshot),
    methods.submitMCPPublication(scope, snapshot),
  ]);
  const { pending } = await methods.getMCPPublicationStatus(scope);
  expect(results).toEqual(expect.arrayContaining([null, pending]));
  expect(pending).not.toBeNull();
  if (!pending) {
    throw new Error('Expected a pending request');
  }
  await tenantStorage.run({ tenantId }, async () =>
    servers.updateOne({ _id: server._id }, { 'config.url': 'https://example.test/edited' }),
  );
  expect(
    await mongoose.models.MCPPublication.findById(pending.id).select('+snapshot').lean(),
  ).toMatchObject({ snapshot: { config }, status: 'pending' });

  expect(await methods.withdrawMCPPublication({ ...scope, tenantId: 'tenant-b' }, pending.id)).toBe(
    false,
  );
  expect(await methods.withdrawMCPPublication(scope, pending.id)).toBe(true);
  const next = await methods.submitMCPPublication(scope, snapshot);
  expect(next?.id).not.toBe(pending.id);
  expect(await methods.withdrawMCPPublication(scope, pending.id)).toBe(false);
  expect(await methods.getMCPPublicationStatus(scope)).toEqual({ pending: next });
});

async function submit(tenantId = tenant) {
  const publisher = String(new mongoose.Types.ObjectId());
  const reviewer = String(new mongoose.Types.ObjectId());
  const server = await deps.createMCPServer({ author: publisher, config });
  const scope = { source: String(server._id), tenantId, publisher };
  const snapshot: { serverName: string; config: MCPOptions } = {
    serverName: server.serverName,
    config,
  };
  const receipt = await methods.submitMCPPublication(scope, snapshot);
  if (!receipt) {
    throw new Error('Expected a submitted publication');
  }
  return {
    scope,
    snapshot,
    review: {
      id: receipt.id,
      reviewer,
      tenantId,
      prepare: (saved: typeof snapshot) => saved.config,
    },
  };
}

it('lists only live public platform copies and returns publication status for owned originals', async () => {
  const tenantId = `${tenant}-catalog`;
  const outsider = String(new mongoose.Types.ObjectId());
  await tenantStorage.run({ tenantId }, async () => {
    const { scope, snapshot, review } = await submit(tenantId);
    const catalog = (publisher = scope.publisher) =>
      methods.getMCPPublicationCatalog({ tenantId, publisher });
    const draft = await deps.createMCPServer({ author: scope.publisher, config });
    const draftId = String(draft._id);
    // Public sharing alone does not make an original a platform listing.
    await deps.grantPermission(
      PrincipalType.PUBLIC,
      null,
      ResourceType.MCPSERVER,
      draftId,
      PermissionBits.VIEW,
    );

    const pendingCopy = await deps.createMCPServer({
      author: scope.publisher,
      config,
      publication: review.id,
    });
    await deps.grantPermission(
      PrincipalType.PUBLIC,
      null,
      ResourceType.MCPSERVER,
      pendingCopy._id,
      PermissionBits.VIEW,
    );
    expect(await catalog()).toEqual({
      originals: { [draftId]: 'unpublished', [scope.source]: 'pending' },
      listed: [],
    });

    await methods.reviewMCPPublication({ ...review, decision: { status: 'rejected' } });
    expect(await catalog()).toEqual({
      originals: { [draftId]: 'unpublished', [scope.source]: 'rejected' },
      listed: [],
    });
    const receipt = await methods.submitMCPPublication(scope, snapshot);
    if (!receipt) {
      throw new Error('Expected a new publication after rejection');
    }
    expect((await catalog()).originals[scope.source]).toBe('pending');

    const result = await methods.reviewMCPPublication({
      ...review,
      id: receipt.id,
      decision: { status: 'approved' },
    });
    if (!result.ok || !result.platform) {
      throw new Error('Expected a platform copy');
    }
    const { id } = result.platform;
    expect(await catalog()).toEqual({
      originals: { [draftId]: 'unpublished', [scope.source]: 'approved' },
      listed: [id],
      entries: { [id]: { title: config.title } },
    });
    expect(await catalog(review.reviewer)).toMatchObject({ originals: {}, listed: [id] });
    expect(await catalog(outsider)).toMatchObject({ originals: {}, listed: [id] });

    const grants = mongoose.models.AclEntry;
    await grants.updateOne(
      { resourceId: id, principalType: PrincipalType.PUBLIC },
      { expiredAt: new Date(0) },
    );
    await deps.grantPermission(
      PrincipalType.USER,
      outsider,
      ResourceType.MCPSERVER,
      id,
      PermissionBits.VIEW,
    );
    expect(await catalog(outsider)).toEqual({ originals: {}, listed: [] });
    await grants.deleteOne({ resourceId: id, principalType: PrincipalType.PUBLIC });
    await deps.grantPermission(
      PrincipalType.PUBLIC,
      null,
      ResourceType.MCPSERVER,
      id,
      PermissionBits.VIEW,
    );
    expect((await catalog()).listed).toEqual([id]);
    await mongoose.models.MCPServer.deleteOne({ _id: id });
    expect(await catalog()).toEqual({
      originals: { [draftId]: 'unpublished', [scope.source]: 'approved' },
      listed: [],
    });
  });
  await tenantStorage.run({ tenantId: 'other' }, async () => {
    const catalog = await methods.getMCPPublicationCatalog({
      tenantId: 'other',
      publisher: outsider,
    });
    expect(catalog).toEqual({ originals: {}, listed: [] });
  });
});

it('commits one public copy for concurrent approvals and keeps the submitted config', async () => {
  await tenantStorage.run({ tenantId: tenant }, async () => {
    const { scope, snapshot, review } = await submit();
    await mongoose.models.MCPServer.updateOne(
      { _id: scope.source },
      { 'config.title': 'Live edit' },
    );
    const pending = await methods.listMCPReviews(tenant, 'pending');
    expect(pending.entries).toContainEqual(
      expect.objectContaining({
        id: review.id,
        title: config.title,
        publisher: scope.publisher,
      }),
    );
    expect(pending.entries[0]).not.toHaveProperty('config');
    expect(pending.pendingCount).toBeGreaterThan(0);

    const approve = () =>
      methods.reviewMCPPublication({ ...review, decision: { status: 'approved' } });
    const results = await Promise.all([approve(), approve()]);
    expect(results).toContainEqual({ ok: false, code: 'not_pending' });
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const detail = await methods.getMCPReview(tenant, review.id);
    expect(detail).toMatchObject({
      config,
      status: 'approved',
      reviewer: review.reviewer,
      reviewedAt: expect.any(String),
    });
    expect(detail?.platform?.id).not.toBe(scope.source);
    expect(detail?.platform?.serverName).not.toBe(snapshot.serverName);
    const copies = await mongoose.models.MCPServer.find({ publication: review.id }).lean();
    expect(copies).toEqual([expect.objectContaining({ config, tenantId: tenant })]);
    expect(String(copies[0]._id)).toBe(detail?.platform?.id);
    expect(await mongoose.models.AclEntry.find({ resourceId: copies[0]._id }).lean()).toEqual([
      expect.objectContaining({
        principalType: PrincipalType.PUBLIC,
        permBits: PermissionBits.VIEW,
        tenantId: tenant,
      }),
    ]);
    const publiclyVisible = await deps.findPublicResourceIds(
      ResourceType.MCPSERVER,
      PermissionBits.VIEW,
    );
    expect(publiclyVisible.map(String)).toContain(detail?.platform?.id);
    expect(
      await methods.findMCPPublicationSource({
        ...scope,
        publisher: review.reviewer,
        source: String(copies[0]._id),
      }),
    ).toBeNull();
    expect(await methods.getMCPPublicationStatus(scope)).toEqual({
      pending: null,
      review: { status: 'approved' },
      published: { version: 1, serverName: detail?.platform?.serverName },
    });
    expect(
      (await methods.listMCPReviews(tenant, 'approved')).entries.map((entry) => entry.id),
    ).toContain(review.id);
  });
});

it('revises the same platform copy after approval and isolates pending and rejected changes', async () => {
  const tenantId = `${tenant}-revisions`;
  await tenantStorage.run({ tenantId }, async () => {
    const { scope, snapshot, review } = await submit(tenantId);
    await mongoose.models.User.collection.insertOne({
      _id: new mongoose.Types.ObjectId(scope.publisher),
      tenantId,
      name: 'Original Publisher',
    });
    const approve = (id: string) =>
      methods.reviewMCPPublication({
        ...review,
        id,
        decision: { status: 'approved' },
      });
    await mongoose.models.User.collection.insertOne({
      _id: new mongoose.Types.ObjectId(review.reviewer),
      tenantId,
      email: 'reviewer@example.test',
      name: 'Platform Reviewer',
    });
    const initial = await methods.getMCPReview(tenantId, review.id);
    expect(initial).not.toHaveProperty('replaces');
    expect(initial?.reviewerName).toBeUndefined();
    const first = await approve(review.id);
    if (!first.ok || !first.platform) throw new Error('Expected the published MCP');
    const { id } = first.platform;
    expect(await methods.getMCPReview(tenantId, review.id)).toMatchObject({
      reviewer: review.reviewer,
      reviewerName: 'Platform Reviewer',
      version: 1,
    });
    const next = {
      ...snapshot,
      config: {
        ...config,
        url: 'https://updated.example.test/mcp',
        description: 'Updated description',
        listing: {
          overview: 'Reviewed content',
          integration: {
            url: 'https://public.example.com/mcp',
            transport: 'streamable-http' as const,
            authentication: 'Use your own key',
          },
        },
      },
    };
    const catalog = () =>
      methods.getMCPPublicationCatalog({ publisher: scope.publisher, tenantId });
    const revisions = await Promise.all([
      methods.submitMCPPublication(scope, next),
      methods.submitMCPPublication(scope, next),
    ]);
    const pending = revisions.find(Boolean);
    if (!pending) throw new Error('Expected a version application');
    expect(revisions.filter(Boolean)).toHaveLength(1);
    expect(await methods.getMCPReview(tenantId, pending.id)).toMatchObject({
      status: 'pending',
      replaces: 1,
      publisherName: 'Original Publisher',
    });
    expect(await methods.getMCPPublicationStatus(scope)).toEqual({
      pending,
      published: { version: 1, serverName: first.platform.serverName },
    });
    expect((await catalog()).entries?.[id]).toEqual({
      publisherName: 'Original Publisher',
      title: config.title,
    });
    await methods.reviewMCPPublication({
      ...review,
      id: pending.id,
      decision: { status: 'rejected' },
    });
    expect(await methods.getMCPPublicationStatus(scope)).toMatchObject({
      pending: null,
      review: { status: 'rejected' },
      published: { version: 1 },
    });
    const withdrawn = await methods.submitMCPPublication(scope, next);
    expect(await methods.withdrawMCPPublication(scope, withdrawn!.id)).toBe(true);
    const saved = await methods.submitMCPPublication(scope, next);
    if (!saved) throw new Error('Expected a resubmitted version');
    const results = await Promise.all([approve(saved.id), approve(saved.id)]);
    expect(results).toContainEqual({ ok: true, platform: first.platform });
    expect(results).toContainEqual({ ok: false, code: 'not_pending' });
    expect(await methods.getMCPPublicationStatus(scope)).toMatchObject({
      published: { version: 2 },
    });
    expect(await catalog()).toMatchObject({
      listed: [id],
      entries: {
        [id]: {
          publisherName: 'Original Publisher',
          description: next.config.description,
          listing: next.config.listing,
        },
      },
    });
    expect(JSON.stringify(await catalog())).not.toContain(next.config.url);
    expect(await mongoose.models.MCPServer.findById(id).lean()).toMatchObject({
      config: next.config,
      credentialRevision: saved.id,
    });
    expect(await mongoose.models.AclEntry.countDocuments({ resourceId: id })).toBe(1);
  });
});

it('scopes the queue and decisions to the tenant and saves rejection metadata', async () => {
  const { scope, snapshot, review } = await tenantStorage.run({ tenantId: tenant }, async () =>
    submit(),
  );
  const decision = { status: 'rejected', reason: 'Please clarify the purpose.' } as const;
  await tenantStorage.run({ tenantId: 'other' }, async () => {
    expect(await methods.listMCPReviews('other', 'pending')).toEqual({
      entries: [],
      after: null,
      pendingCount: 0,
    });
    expect(await methods.getMCPReview('other', review.id)).toBeNull();
    expect(await methods.reviewMCPPublication({ ...review, tenantId: 'other', decision })).toEqual({
      ok: false,
      code: 'not_found',
    });
    await expect(methods.getMCPReview(tenant, review.id)).rejects.toThrow('active tenant');
  });
  await tenantStorage.run({ tenantId: tenant }, async () => {
    expect(await methods.reviewMCPPublication({ ...review, decision })).toEqual({ ok: true });
    expect(await methods.getMCPReview(tenant, review.id)).toMatchObject({
      ...decision,
      reviewer: review.reviewer,
      reviewedAt: expect.any(String),
      config,
    });
    expect(
      (await methods.listMCPReviews(tenant, 'rejected')).entries.map((entry) => entry.id),
    ).toContain(review.id);
    expect(await methods.getMCPPublicationStatus(scope)).toEqual({
      pending: null,
      review: decision,
    });
    expect(await methods.reviewMCPPublication({ ...review, decision })).toEqual({
      ok: false,
      code: 'not_pending',
    });
    expect(await mongoose.models.MCPServer.exists({ publication: review.id })).toBeNull();
    expect((await methods.submitMCPPublication(scope, snapshot))?.id).not.toBe(review.id);
  });
});

it.each(['create', 'grant', 'link'])(
  'rolls back approval when %s fails and permits retry',
  async (step) => {
    const tenantId = `${tenant}-${step}`;
    await tenantStorage.run({ tenantId }, async () => {
      const { review } = await submit(tenantId);
      const failure = new Error('simulated failure');
      const publications = mongoose.models.MCPPublication;
      if (step === 'create') {
        jest.spyOn(deps, 'createMCPServer').mockRejectedValueOnce(failure);
      } else if (step === 'grant') {
        jest.spyOn(deps, 'grantPermission').mockRejectedValueOnce(failure);
      } else {
        const update = publications.updateOne.bind(publications);
        jest
          .spyOn(publications, 'updateOne')
          .mockImplementationOnce(update)
          .mockImplementationOnce(() => {
            throw failure;
          });
      }
      const approve = () =>
        methods.reviewMCPPublication({ ...review, decision: { status: 'approved' } });
      await expect(approve()).rejects.toThrow(failure);
      expect(await methods.getMCPReview(tenantId, review.id)).toMatchObject({
        status: 'pending',
        reviewer: undefined,
        platform: undefined,
      });
      expect(await mongoose.models.MCPServer.countDocuments({})).toBe(1);
      expect(await mongoose.models.MCPName.countDocuments({})).toBe(1);
      expect(await deps.findPublicResourceIds(ResourceType.MCPSERVER, PermissionBits.VIEW)).toEqual(
        [],
      );
      expect(await approve()).toMatchObject({ ok: true });
    });
  },
);
