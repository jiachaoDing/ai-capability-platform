import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createMCPPublicationMethods } from './mcpPublication';
import { createMCPServerModel } from '~/models/mcpServer';
import { tenantStorage } from '~/config/tenantContext';

it('scopes publication requests, preserves the snapshot, and serializes pending requests', async () => {
  const mongo = await MongoMemoryServer.create();
  try {
    await mongoose.connect(mongo.getUri(), { autoIndex: false });
    const servers = createMCPServerModel(mongoose);
    const methods = createMCPPublicationMethods(mongoose);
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
    const pending = await methods.getPendingMCPPublication(scope);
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

    expect(
      await methods.withdrawMCPPublication({ ...scope, tenantId: 'tenant-b' }, pending.id),
    ).toBe(false);
    expect(await methods.withdrawMCPPublication(scope, pending.id)).toBe(true);
    const next = await methods.submitMCPPublication(scope, snapshot);
    expect(next?.id).not.toBe(pending.id);
    expect(await methods.withdrawMCPPublication(scope, pending.id)).toBe(false);
    expect(await methods.getPendingMCPPublication(scope)).toEqual(next);
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
}, 60_000);
