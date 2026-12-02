import { isDeepStrictEqual } from 'node:util';
import type { IndexDescriptionInfo } from 'mongodb';
import type { Connection } from 'mongoose';
import { buildIndexWithRetry } from '~/utils/retry';

export const pendingPublicationIndex = {
  key: { tenantId: 1, source: 1 } as const,
  options: {
    name: 'mcp_publication_pending',
    unique: true,
    partialFilterExpression: { status: 'pending' },
  },
};

const legacyKey = { source: 1, tenantId: 1 } as const;
const legacyName = 'source_1_tenantId_1';
const alternateName = 'tenantId_1_source_1';
const bridgeName = 'mcp_publication_pending_bridge';

function matchesKey(index: IndexDescriptionInfo, key: Record<string, number>): boolean {
  return (
    index.unique === true &&
    !index.sparse &&
    !index.collation &&
    index.expireAfterSeconds == null &&
    isDeepStrictEqual(Object.entries(index.key), Object.entries(key))
  );
}

function matchesPending(index: IndexDescriptionInfo, key: Record<string, number>): boolean {
  return (
    matchesKey(index, key) &&
    isDeepStrictEqual(
      index.partialFilterExpression,
      pendingPublicationIndex.options.partialFilterExpression,
    )
  );
}

export async function migrateMCPPublicationIndex(
  connection: Connection,
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<{ pendingIndex: boolean; legacyIndex: boolean }> {
  if (!connection.db) throw new Error('MongoDB connection is required');
  const collection = connection.db.collection('mcppublications');
  const { key, options } = pendingPublicationIndex;
  const indexes = await collection.indexes().catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 26) return [];
    throw error;
  });
  const legacy = indexes.find((index) => index.name === legacyName);
  const previous = legacy?.partialFilterExpression?.status?.$in;
  if (
    legacy &&
    (!matchesKey(legacy, legacyKey) ||
      !Array.isArray(previous) ||
      previous.length !== 2 ||
      !isDeepStrictEqual(legacy.partialFilterExpression, { status: { $in: previous } }) ||
      !previous.includes('approved') ||
      !previous.includes('pending'))
  ) {
    throw new Error('Unexpected MCP publication index definition');
  }
  const replacement = indexes.find((index) => index.name === options.name);
  const alternate = indexes.find((index) => index.name === alternateName);
  const bridge = indexes.find((index) => index.name === bridgeName);
  if (
    (replacement && !matchesPending(replacement, key)) ||
    (alternate && !matchesPending(alternate, key)) ||
    (bridge && !matchesPending(bridge, legacyKey))
  ) {
    throw new Error('Unexpected MCP pending publication index definition');
  }
  if (dryRun) {
    return {
      pendingIndex: !!replacement,
      legacyIndex: !!legacy,
    };
  }

  async function ensure(fields: typeof key | typeof legacyKey, name: string): Promise<void> {
    await buildIndexWithRetry(
      () => collection.createIndex(fields, { ...options, name }),
      `createIndex(${name})`,
    );
    const index = (await collection.indexes()).find((index) => index.name === name);
    if (!index || !matchesPending(index, fields)) {
      throw new Error(`MCP pending publication index ${name} was not verified`);
    }
  }

  async function drop(name: string): Promise<void> {
    await buildIndexWithRetry(() => collection.dropIndex(name), `dropIndex(${name})`).catch(
      (error: unknown) => {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 27) throw error;
      },
    );
  }

  // MongoDB refuses an equivalent index under a new name. Keep a uniqueness
  // constraint in place while replacing the alternate index.
  const needsBridge = !!alternate && !legacy && !replacement;
  if (needsBridge) await ensure(legacyKey, bridgeName);
  if (alternate) await drop(alternateName);
  await ensure(key, options.name);
  if (legacy) await drop(legacyName);
  if (bridge || needsBridge) await drop(bridgeName);

  return { pendingIndex: true, legacyIndex: false };
}
