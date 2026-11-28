import { Schema, Types } from 'mongoose';
import type { MCPOptions, MCPPublicationResponse } from 'librechat-data-provider';
import type { Model } from 'mongoose';
import type { MCPServerDocument } from '~/types';

interface Scope {
  source: string;
  publisher: string;
  tenantId: string | null;
}

interface Application {
  source: Types.ObjectId;
  publisher: Types.ObjectId;
  tenantId: string | null;
  snapshot: object;
  status: 'pending' | 'withdrawn';
  submittedAt: Date;
}

type Receipt = MCPPublicationResponse['pending'];
interface Source {
  serverName: string;
  config: MCPOptions;
}

export interface MCPPublicationMethods {
  findMCPPublicationSource(scope: Scope): Promise<Source | null>;
  getPendingMCPPublication(scope: Scope): Promise<Receipt>;
  submitMCPPublication(scope: Scope, snapshot: Source): Promise<Receipt>;
  withdrawMCPPublication(scope: Scope, id: string): Promise<boolean>;
}

export function createMCPPublicationMethods(
  mongoose: typeof import('mongoose'),
): MCPPublicationMethods {
  const schema = new Schema<Application>({
    source: { type: Schema.Types.ObjectId, required: true, immutable: true },
    publisher: { type: Schema.Types.ObjectId, required: true, immutable: true },
    tenantId: { type: String, default: null, immutable: true },
    snapshot: { type: Schema.Types.Mixed, required: true, immutable: true, select: false },
    status: { type: String, enum: ['pending', 'withdrawn'], required: true },
    submittedAt: { type: Date, required: true, immutable: true },
  });
  schema.index(
    { tenantId: 1, source: 1 },
    { unique: true, partialFilterExpression: { status: 'pending' } },
  );
  const publications: Model<Application> =
    mongoose.models.MCPPublication ?? mongoose.model<Application>('MCPPublication', schema);
  const pending = (scope: Scope) => ({ ...scope, status: 'pending' as const });
  let indexes: Promise<void> | undefined;

  return {
    async findMCPPublicationSource({ source, publisher, tenantId }: Scope) {
      const servers = mongoose.models.MCPServer as Model<MCPServerDocument>;
      const server = await servers
        .findOne({
          _id: source,
          author: publisher,
          tenantId: tenantId ?? { $in: [null, ''] },
        })
        .select('serverName config tenantId')
        .lean<Pick<MCPServerDocument, 'serverName' | 'config' | 'tenantId'>>();
      return server && (server.tenantId || null) === tenantId
        ? { serverName: server.serverName, config: server.config }
        : null;
    },
    async getPendingMCPPublication(scope: Scope) {
      const record = await publications.findOne(pending(scope)).select('submittedAt').lean();
      return record
        ? { id: String(record._id), submittedAt: record.submittedAt.toISOString() }
        : null;
    },
    async submitMCPPublication(scope: Scope, snapshot: Source) {
      indexes ??= publications.createIndexes().catch((error) => {
        indexes = undefined;
        throw error;
      });
      await indexes;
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
  };
}
