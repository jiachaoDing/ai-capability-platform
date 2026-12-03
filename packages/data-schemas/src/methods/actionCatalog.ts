import { Schema, Types } from 'mongoose';
import type { CatalogActionDefinition } from 'librechat-data-provider';
import type { Model } from 'mongoose';
import { getTenantId, SYSTEM_TENANT_ID } from '~/config/tenantContext';

export type ActionCatalogVersion = CatalogActionDefinition & {
  secret?: string;
  binding?: string;
};

interface Submission {
  id: string;
  version: ActionCatalogVersion;
  submittedAt: Date;
}

export interface ActionCatalogRecord {
  id: string;
  tenantId: string | null;
  author: string;
  revision: number;
  draft: ActionCatalogVersion;
  pending?: Submission;
  live?: ActionCatalogVersion;
  version?: number;
  reason?: string;
}

interface Credential {
  tenantId: string | null;
  user: string;
  action: string;
  binding: string;
  secret: string;
}

export interface ActionCatalogMethods {
  findCatalogActions(user: string, ids?: string[]): Promise<ActionCatalogRecord[]>;
  createCatalogAction(author: string, draft: ActionCatalogVersion): Promise<ActionCatalogRecord>;
  editCatalogAction(
    author: string,
    id: string,
    revision: number,
    draft: ActionCatalogVersion,
  ): Promise<ActionCatalogRecord | null>;
  submitCatalogAction(
    author: string,
    id: string,
    revision: number,
    draft: ActionCatalogVersion,
  ): Promise<boolean>;
  withdrawCatalogAction(author: string, id: string, request: string): Promise<boolean>;
  unpublishCatalogAction(author: string, id: string): Promise<boolean>;
  listCatalogActionReviews(): Promise<ActionCatalogRecord[]>;
  findCatalogActionReview(id: string, request: string): Promise<ActionCatalogRecord | null>;
  decideCatalogAction(
    id: string,
    request: string,
    decision: { live: ActionCatalogVersion } | { reason: string },
  ): Promise<boolean>;
  findCatalogActionKeys(user: string, ids: string[]): Promise<Credential[]>;
  setCatalogActionKey(user: string, action: string, binding: string, secret: string): Promise<void>;
  unsetCatalogActionKey(user: string, action: string): Promise<void>;
}

export function createActionCatalogMethods(
  mongoose: typeof import('mongoose'),
): ActionCatalogMethods {
  const definition = new Schema<ActionCatalogVersion>(
    {
      name: String,
      description: String,
      spec: String,
      url: String,
      auth: String,
      scheme: String,
      header: String,
      operations: [String],
      secret: String,
      binding: String,
    },
    { _id: false },
  );
  const schema = new Schema<ActionCatalogRecord>(
    {
      id: { type: String, required: true },
      tenantId: { type: String, default: null, immutable: true },
      author: { type: String, required: true, immutable: true },
      revision: { type: Number, required: true },
      draft: { type: definition, required: true },
      pending: {
        type: new Schema({ id: String, version: definition, submittedAt: Date }, { _id: false }),
        default: undefined,
      },
      live: definition,
      version: Number,
      reason: String,
    },
    { id: false },
  );
  schema.index({ tenantId: 1, id: 1 }, { unique: true });
  schema.index({ tenantId: 1, author: 1 });
  schema.index({ tenantId: 1, 'pending.id': 1 });

  const credentials = new Schema<Credential>({
    tenantId: { type: String, default: null, immutable: true },
    user: { type: String, required: true },
    action: { type: String, required: true },
    binding: { type: String, required: true },
    secret: { type: String, required: true },
  });
  credentials.index({ tenantId: 1, user: 1, action: 1, binding: 1 }, { unique: true });

  const actions: Model<ActionCatalogRecord> =
    mongoose.models.ActionCatalog ?? mongoose.model<ActionCatalogRecord>('ActionCatalog', schema);
  const keys: Model<Credential> =
    mongoose.models.ActionCatalogKey ?? mongoose.model<Credential>('ActionCatalogKey', credentials);

  function tenant() {
    const tenantId = getTenantId() || null;
    if (tenantId === SYSTEM_TENANT_ID) throw new Error('Action catalog requires a tenant context');
    return { tenantId };
  }

  return {
    async findCatalogActions(user: string, ids?: string[]) {
      const query = actions.find({
        ...tenant(),
        ...(ids && { id: { $in: ids } }),
        $or: [{ author: user }, { live: { $exists: true } }],
      });
      if (!ids) query.select('-draft.spec -draft.secret -live.spec -live.secret -pending.version');
      return query.read('primary').lean<ActionCatalogRecord[]>();
    },
    async createCatalogAction(author: string, draft: ActionCatalogVersion) {
      const id = new Types.ObjectId().toHexString();
      const record = await actions.create({ ...tenant(), id, author, draft, revision: 1 });
      return record.toObject();
    },
    async editCatalogAction(
      author: string,
      id: string,
      revision: number,
      draft: ActionCatalogVersion,
    ) {
      return actions
        .findOneAndUpdate(
          { ...tenant(), id, author, revision },
          { $set: { draft }, $inc: { revision: 1 } },
          { returnDocument: 'after' },
        )
        .lean<ActionCatalogRecord | null>();
    },
    async submitCatalogAction(
      author: string,
      id: string,
      revision: number,
      draft: ActionCatalogVersion,
    ) {
      const pending = {
        id: new Types.ObjectId().toHexString(),
        version: draft,
        submittedAt: new Date(),
      };
      const result = await actions.updateOne(
        { ...tenant(), id, author, revision, pending: { $exists: false } },
        { $set: { pending }, $unset: { reason: 1 } },
      );
      return result.modifiedCount === 1;
    },
    async withdrawCatalogAction(author: string, id: string, request: string) {
      const result = await actions.updateOne(
        { ...tenant(), id, author, 'pending.id': request },
        { $unset: { pending: 1 } },
      );
      return result.modifiedCount === 1;
    },
    async unpublishCatalogAction(author: string, id: string) {
      const result = await actions.updateOne(
        { ...tenant(), id, author, live: { $exists: true } },
        { $unset: { live: 1, pending: 1 } },
      );
      return result.modifiedCount === 1;
    },
    async listCatalogActionReviews() {
      return actions
        .find({ ...tenant(), 'pending.id': { $exists: true } })
        .sort({ 'pending.submittedAt': 1, 'pending.id': 1 })
        .select('id author pending')
        .read('primary')
        .lean<ActionCatalogRecord[]>();
    },
    async findCatalogActionReview(id: string, request: string) {
      return actions
        .findOne({ ...tenant(), id, 'pending.id': request })
        .read('primary')
        .lean<ActionCatalogRecord | null>();
    },
    async decideCatalogAction(
      id: string,
      request: string,
      decision: { live: ActionCatalogVersion } | { reason: string },
    ) {
      const filter = { ...tenant(), id, 'pending.id': request };
      const update =
        'live' in decision
          ? { $set: decision, $inc: { version: 1 }, $unset: { pending: 1, reason: 1 } }
          : { $set: decision, $unset: { pending: 1 } };
      const result = await actions.updateOne(filter, update);
      return result.modifiedCount === 1;
    },
    async findCatalogActionKeys(user: string, ids: string[]) {
      return keys
        .find({ ...tenant(), user, action: { $in: ids } })
        .read('primary')
        .lean<Credential[]>();
    },
    async setCatalogActionKey(user: string, action: string, binding: string, secret: string) {
      const filter = { ...tenant(), user, action, binding };
      await keys.updateOne(filter, { $set: { secret } }, { upsert: true });
    },
    async unsetCatalogActionKey(user: string, action: string) {
      await keys.deleteMany({ ...tenant(), user, action });
    },
  };
}
