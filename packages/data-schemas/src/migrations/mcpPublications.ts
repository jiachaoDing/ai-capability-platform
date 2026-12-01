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

export async function migrateMCPPublicationIndex(
  connection: Connection,
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<{ pendingIndex: boolean; legacyIndex: boolean }> {
  if (!connection.db) throw new Error('MongoDB connection is required');
  const collection = connection.db.collection('mcppublications');
  const legacyName = 'source_1_tenantId_1';
  const indexes = await collection.indexes().catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 26) return [];
    throw error;
  });
  const legacy = indexes.find((index) => index.name === legacyName);
  const previous = legacy?.partialFilterExpression?.status?.$in;
  if (
    legacy &&
    (!legacy.unique ||
      legacy.key.source !== 1 ||
      legacy.key.tenantId !== 1 ||
      Object.keys(legacy.key).length !== 2 ||
      !Array.isArray(previous) ||
      previous.length !== 2 ||
      !previous.includes('pending') ||
      !previous.includes('approved'))
  ) {
    throw new Error('Unexpected MCP publication index definition');
  }
  const { key, options } = pendingPublicationIndex;
  if (dryRun) {
    return {
      pendingIndex: indexes.some((index) => index.name === options.name),
      legacyIndex: !!legacy,
    };
  }
  await buildIndexWithRetry(
    () => collection.createIndex(key, options),
    `createIndex(${options.name})`,
  );
  const replacement = (await collection.indexes()).find((index) => index.name === options.name);
  if (
    !replacement?.unique ||
    replacement.partialFilterExpression?.status !== 'pending' ||
    Object.keys(replacement.key).length !== 2 ||
    replacement.key.tenantId !== 1 ||
    replacement.key.source !== 1
  ) {
    throw new Error('MCP pending publication index was not verified');
  }
  if (legacy) {
    await buildIndexWithRetry(
      () => collection.dropIndex(legacyName),
      `dropIndex(${legacyName})`,
    ).catch((error: unknown) => {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 27) throw error;
    });
  }
  return { pendingIndex: true, legacyIndex: false };
}
