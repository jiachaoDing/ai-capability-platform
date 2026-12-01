import { Schema, Types } from 'mongoose';
import {
  AccessRoleIds,
  MCPListingSchema,
  PermissionBits,
  PrincipalType,
  ResourceType,
} from 'librechat-data-provider';
import type {
  MCPOptions,
  MCPPublicationCatalog,
  MCPPublicationResponse,
  MCPReviewDecision,
  MCPReviewDetail,
  MCPReviewList,
  MCPReviewStatus,
} from 'librechat-data-provider';
import type { Model } from 'mongoose';
import type { IAclEntry, MCPServerDocument } from '~/types';
import type { AccessRoleMethods } from './accessRole';
import type { MCPServerMethods } from './mcpServer';
import type { AclEntryMethods } from './aclEntry';
import { getTenantId, SYSTEM_TENANT_ID } from '~/config/tenantContext';
import { pendingPublicationIndex } from '~/migrations/mcpPublications';
import { withRequiredTransaction } from '~/utils/transactions';
import { permissionBitSupersets } from './aclEntry';

interface Scope {
  source: string;
  publisher: string;
  tenantId: string | null;
}

interface Application {
  source: Types.ObjectId;
  publisher: Types.ObjectId;
  tenantId: string | null;
  snapshot: Source;
  status: MCPReviewStatus | 'withdrawn';
  submittedAt: Date;
  reviewer?: Types.ObjectId;
  reviewedAt?: Date;
  reason?: string;
  platform?: { id: Types.ObjectId; serverName: string };
  version?: number;
}

type Receipt = MCPPublicationResponse['pending'];
interface Source {
  serverName: string;
  config: MCPOptions;
}

type Tenant = Scope['tenantId'];
type ReviewResult =
  | { ok: true; platform?: MCPReviewDetail['platform'] }
  | { ok: false; code: 'not_found' | 'not_pending' | 'invalid_snapshot' | 'platform_missing' };

interface Review {
  id: string;
  tenantId: Tenant;
  reviewer: string;
  decision: MCPReviewDecision;
  prepare: (snapshot: Source) => MCPOptions | null;
  changesConnection?: (previous: MCPOptions, next: MCPOptions) => boolean;
  reservedServerNames?: Iterable<string>;
}

type Deps = Pick<MCPServerMethods, 'createMCPServer'> &
  Pick<AclEntryMethods, 'grantPermission'> &
  Pick<AccessRoleMethods, 'findRoleByIdentifier'>;

const PAGE_SIZE = 20;
const visibleStatuses: MCPReviewStatus[] = ['pending', 'approved', 'rejected'];
const latestStatus = { submittedAt: -1, _id: -1 } as const;

export interface MCPPublicationMethods {
  findMCPPublicationSource(scope: Scope): Promise<Source | null>;
  getMCPPublicationStatus(scope: Scope): Promise<MCPPublicationResponse>;
  getMCPPublicationCatalog(scope: Omit<Scope, 'source'>): Promise<MCPPublicationCatalog>;
  submitMCPPublication(scope: Scope, snapshot: Source): Promise<Receipt>;
  withdrawMCPPublication(scope: Scope, id: string): Promise<boolean>;
  listMCPReviews(tenantId: Tenant, status: MCPReviewStatus, after?: string): Promise<MCPReviewList>;
  getMCPReview(tenantId: Tenant, id: string): Promise<MCPReviewDetail | null>;
  reviewMCPPublication(input: Review): Promise<ReviewResult>;
}

export function createMCPPublicationMethods(
  mongoose: typeof import('mongoose'),
  deps: Deps,
): MCPPublicationMethods {
  const schema = new Schema<Application>({
    source: { type: Schema.Types.ObjectId, required: true, immutable: true },
    publisher: { type: Schema.Types.ObjectId, required: true, immutable: true },
    tenantId: { type: String, default: null, immutable: true },
    snapshot: { type: Schema.Types.Mixed, required: true, immutable: true, select: false },
    status: {
      type: String,
      enum: ['pending', 'withdrawn', 'approved', 'rejected'],
      required: true,
    },
    submittedAt: { type: Date, required: true, immutable: true },
    reviewer: Schema.Types.ObjectId,
    reviewedAt: Date,
    reason: String,
    platform: { id: Schema.Types.ObjectId, serverName: String },
    version: Number,
  });
  schema.index(pendingPublicationIndex.key, pendingPublicationIndex.options);
  schema.index({ tenantId: 1, status: 1, _id: -1 });
  const publications: Model<Application> =
    mongoose.models.MCPPublication ?? mongoose.model<Application>('MCPPublication', schema);
  const pending = (scope: Scope) => ({ ...scope, status: 'pending' as const });
  let indexes: Promise<void> | undefined;

  function ensureIndexes(): Promise<void> {
    indexes ??= publications.createIndexes().catch((error) => {
      indexes = undefined;
      throw error;
    });
    return indexes;
  }

  function requireTenant(tenantId: Tenant): void {
    if (tenantId === SYSTEM_TENANT_ID || (getTenantId() || null) !== tenantId) {
      throw new Error('MCP review tenant does not match the active tenant');
    }
  }

  async function publisherNames(tenantId: Tenant, ids: Types.ObjectId[]) {
    if (!ids.length) {
      return new Map<string, string>();
    }
    const users = await mongoose.models.User.find({
      _id: { $in: ids },
      tenantId: tenantId ?? { $in: [null, ''] },
    })
      .select('name username')
      .lean<Array<{ _id: Types.ObjectId; name?: string; username?: string }>>();
    return new Map(users.map((user) => [String(user._id), user.name || user.username || '']));
  }

  function entry(record: Application & { _id: Types.ObjectId }, names: Map<string, string>) {
    const publisher = String(record.publisher);
    return {
      id: String(record._id),
      publisher,
      publisherName: names.get(publisher) || undefined,
      serverName: record.snapshot.serverName,
      title: record.snapshot.config?.title,
      description: record.snapshot.config?.description,
      status: record.status as MCPReviewStatus,
      submittedAt: record.submittedAt.toISOString(),
      ...(record.status === 'approved' && { version: record.version ?? 1 }),
    };
  }

  return {
    async findMCPPublicationSource({ source, publisher, tenantId }: Scope) {
      const servers = mongoose.models.MCPServer as Model<MCPServerDocument>;
      const server = await servers
        .findOne({
          _id: source,
          author: publisher,
          publication: { $exists: false },
          tenantId: tenantId ?? { $in: [null, ''] },
        })
        .select('serverName config tenantId')
        .lean<Pick<MCPServerDocument, 'serverName' | 'config' | 'tenantId'>>();
      return server && (server.tenantId || null) === tenantId
        ? { serverName: server.serverName, config: server.config }
        : null;
    },
    async getMCPPublicationStatus(scope: Scope) {
      const [record, approved] = await Promise.all([
        publications
          .findOne({ ...scope, status: { $in: visibleStatuses } })
          .sort({ submittedAt: -1, _id: -1 })
          .select('status submittedAt reason')
          .lean(),
        publications
          .findOne({ ...scope, status: 'approved' })
          .sort({ version: -1, _id: -1 })
          .select('version platform.serverName')
          .lean(),
      ]);
      const live = approved?.platform?.serverName;
      const version = approved
        ? { published: { version: approved.version ?? 1, ...(live && { serverName: live }) } }
        : undefined;
      if (record?.status === 'pending') {
        return {
          pending: { id: String(record._id), submittedAt: record.submittedAt.toISOString() },
          ...version,
        };
      }
      if (record?.status === 'approved' || record?.status === 'rejected') {
        return {
          pending: null,
          review: { status: record.status, reason: record.reason },
          ...version,
        };
      }
      return { pending: null };
    },
    async getMCPPublicationCatalog({ publisher, tenantId }) {
      requireTenant(tenantId);
      const partition = tenantId ?? { $in: [null, ''] };
      const publisherId = new Types.ObjectId(publisher);
      const servers = mongoose.models.MCPServer as Model<MCPServerDocument>;
      const [resources, applications] = await Promise.all([
        servers
          .find({
            tenantId: partition,
            $or: [
              { author: publisherId, publication: { $exists: false } },
              { publication: { $exists: true } },
            ],
          })
          .select('serverName publication config.title config.description config.listing')
          .read('primary')
          .lean(),
        publications
          .find({
            tenantId,
            $or: [
              { publisher: publisherId, status: { $in: visibleStatuses } },
              {
                status: 'approved',
                'platform.id': { $exists: true },
                $or: [{ version: 1 }, { version: { $exists: false } }],
              },
            ],
          })
          .select('publisher source status platform')
          .sort(latestStatus)
          .read('primary')
          .lean(),
      ]);

      const originals: MCPPublicationCatalog['originals'] = {};
      const copies = new Map<string, (typeof resources)[number]>();
      for (const resource of resources) {
        const id = String(resource._id);
        if (!Object.prototype.hasOwnProperty.call(resource, 'publication')) {
          originals[id] = 'unpublished';
        } else if (resource.publication) {
          copies.set(id, resource);
        }
      }

      const candidates = new Map<string, Types.ObjectId>();
      for (const application of applications) {
        const { _id, source, status, platform } = application;
        const original = String(source);
        if (
          originals[original] === 'unpublished' &&
          application.publisher.equals(publisherId) &&
          status !== 'withdrawn'
        ) {
          originals[original] = status;
        }
        if (status !== 'approved' || !platform?.id || String(platform.id) === original) {
          continue;
        }
        const copy = copies.get(String(platform.id));
        if (
          copy &&
          String(copy.publication) === String(_id) &&
          copy.serverName === platform.serverName
        ) {
          candidates.set(String(platform.id), application.publisher);
        }
      }
      if (!candidates.size) {
        return { originals, listed: [] };
      }
      const acl = mongoose.models.AclEntry as Model<IAclEntry>;
      const [visible, names] = await Promise.all([
        acl
          .find({
            tenantId: partition,
            resourceType: ResourceType.MCPSERVER,
            resourceId: { $in: [...candidates.keys()] },
            principalType: PrincipalType.PUBLIC,
            permBits: { $in: permissionBitSupersets(PermissionBits.VIEW) },
            $or: [{ expiredAt: null }, { expiredAt: { $gt: new Date() } }],
          })
          .read('primary')
          .distinct('resourceId'),
        publisherNames(tenantId, [...candidates.values()]),
      ]);
      const listed = visible.map(String);
      const entries: NonNullable<MCPPublicationCatalog['entries']> = {};
      for (const id of listed) {
        const config = copies.get(id)?.config;
        const listing = MCPListingSchema.safeParse(config?.listing);
        entries[id] = {
          publisherName: names.get(String(candidates.get(id))) || undefined,
          title: config?.title,
          description: config?.description,
          ...(listing.success && { listing: listing.data }),
        };
      }
      return { originals, listed, ...(listed.length > 0 && { entries }) };
    },
    async submitMCPPublication(scope: Scope, snapshot: Source) {
      await ensureIndexes();
      try {
        const record = await publications.create({
          ...pending(scope),
          snapshot,
          submittedAt: new Date(),
        });
        return { id: String(record._id), submittedAt: record.submittedAt.toISOString() };
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 11000) {
          return null;
        }
        throw error;
      }
    },
    async withdrawMCPPublication(scope: Scope, id: string) {
      const result = await publications.updateOne(
        { ...pending(scope), _id: id },
        { status: 'withdrawn' },
      );
      return result.modifiedCount === 1;
    },
    async listMCPReviews(tenantId, status, after) {
      requireTenant(tenantId);
      const [rows, pendingCount] = await Promise.all([
        publications
          .find({ tenantId, status, ...(after && { _id: { $lt: after } }) })
          .sort({ _id: -1 })
          .limit(PAGE_SIZE + 1)
          .select(
            'status submittedAt publisher snapshot.serverName snapshot.config.title snapshot.config.description',
          )
          .lean(),
        publications.countDocuments({ tenantId, status: 'pending' }),
      ]);
      const page = rows.slice(0, PAGE_SIZE);
      const names = await publisherNames(
        tenantId,
        page.map((record) => record.publisher),
      );
      return {
        entries: page.map((record) => entry(record, names)),
        after: rows.length > PAGE_SIZE ? String(page[page.length - 1]._id) : null,
        pendingCount,
      };
    },
    async getMCPReview(tenantId, id) {
      requireTenant(tenantId);
      const record = await publications
        .findOne({ _id: id, tenantId, status: { $in: ['pending', 'approved', 'rejected'] } })
        .select('+snapshot')
        .lean();
      if (!record) {
        return null;
      }
      const people = record.reviewer ? [record.publisher, record.reviewer] : [record.publisher];
      const [names, previous] = await Promise.all([
        publisherNames(tenantId, people),
        record.status === 'approved'
          ? null
          : publications
              .findOne({
                source: record.source,
                publisher: record.publisher,
                tenantId,
                status: 'approved',
                submittedAt: { $lt: record.submittedAt },
              })
              .sort({ version: -1, _id: -1 })
              .select('version')
              .lean(),
      ]);
      const reviewer = record.reviewer?.toString();
      return {
        ...entry(record, names),
        config: record.snapshot.config,
        reviewer,
        reviewerName: (reviewer && names.get(reviewer)) || undefined,
        ...(previous && { replaces: previous.version ?? 1 }),
        reviewedAt: record.reviewedAt?.toISOString(),
        reason: record.reason,
        platform: record.platform?.id && {
          id: record.platform.id.toString(),
          serverName: record.platform.serverName,
        },
      };
    },
    async reviewMCPPublication({
      id,
      tenantId,
      reviewer,
      decision,
      prepare,
      reservedServerNames,
      changesConnection,
    }) {
      requireTenant(tenantId);
      const scope = { _id: id, tenantId };
      const pending = { ...scope, status: 'pending' };
      const review = { status: decision.status, reviewer, reviewedAt: new Date() };
      if (decision.status === 'rejected') {
        const result = await publications.updateOne(pending, {
          ...review,
          reason: decision.reason,
        });
        if (result.modifiedCount === 1) {
          return { ok: true };
        }
        return {
          ok: false,
          code: (await publications.exists(scope)) ? 'not_pending' : 'not_found',
        };
      }

      return withRequiredTransaction<ReviewResult>(
        mongoose,
        async (session) => {
          const record = await publications
            .findOne(scope)
            .select('+snapshot')
            .session(session)
            .lean();
          if (!record) {
            return { ok: false, code: 'not_found' };
          }
          if (record.status !== 'pending') {
            return { ok: false, code: 'not_pending' };
          }
          const config = prepare(record.snapshot);
          if (!config) {
            return { ok: false, code: 'invalid_snapshot' };
          }

          const previous = await publications
            .findOne({
              source: record.source,
              publisher: record.publisher,
              tenantId,
              status: 'approved',
            })
            .sort({ version: -1, _id: -1 })
            .session(session)
            .lean();
          const version = previous ? (previous.version ?? 1) + 1 : 1;
          if (previous) {
            if (!previous.platform) {
              return { ok: false, code: 'platform_missing' };
            }
            const servers = mongoose.models.MCPServer as Model<MCPServerDocument>;
            const copyScope = {
              _id: previous.platform.id,
              serverName: previous.platform.serverName,
              tenantId: tenantId ?? { $in: [null, ''] },
              $or: [
                { currentPublication: previous._id },
                { currentPublication: { $exists: false }, publication: previous._id },
              ],
            };
            const copy = await servers.findOne(copyScope).select('config').session(session).lean();
            if (!copy) {
              return { ok: false, code: 'platform_missing' };
            }
            const rotate = changesConnection?.(copy.config, config) ?? true;
            const replaced = await servers.updateOne(
              copyScope,
              {
                $set: {
                  config,
                  currentPublication: record._id,
                  ...(rotate && { credentialRevision: id }),
                },
              },
              { session },
            );
            if (replaced.modifiedCount !== 1) {
              throw new Error('MCP platform copy changed during approval');
            }
            const platform = {
              id: String(previous.platform.id),
              serverName: previous.platform.serverName,
            };
            const updated = await publications.updateOne(
              pending,
              { ...review, version, platform },
              { session },
            );
            if (updated.modifiedCount !== 1) {
              throw new Error('MCP publication revision changed during approval');
            }
            return { ok: true, platform };
          }

          const updated = await publications.updateOne(
            pending,
            { ...review, version },
            { session },
          );
          if (updated.modifiedCount !== 1) {
            return { ok: false, code: 'not_pending' };
          }
          const role = await deps.findRoleByIdentifier(AccessRoleIds.MCPSERVER_VIEWER, session);
          if (
            role?.resourceType !== ResourceType.MCPSERVER ||
            role.permBits !== PermissionBits.VIEW
          ) {
            throw new Error('MCP Viewer role is unavailable or invalid');
          }
          const server = await deps.createMCPServer({
            author: reviewer,
            config,
            session,
            publication: id,
            reservedServerNames: [record.snapshot.serverName, ...(reservedServerNames ?? [])],
          });
          const grant = await deps.grantPermission(
            PrincipalType.PUBLIC,
            null,
            ResourceType.MCPSERVER,
            server._id,
            role.permBits,
            reviewer,
            session,
            role._id,
          );
          if (!grant) {
            throw new Error('MCP Public Viewer grant was not saved');
          }
          const platform = { id: String(server._id), serverName: server.serverName };
          const result = await publications.updateOne(scope, { platform }, { session });
          if (result.modifiedCount !== 1) {
            throw new Error('MCP publication platform link was not saved');
          }
          return { ok: true, platform };
        },
        ensureIndexes,
      );
    },
  };
}
