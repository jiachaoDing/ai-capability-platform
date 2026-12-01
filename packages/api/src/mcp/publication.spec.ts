import express from 'express';
import request from 'supertest';
import { SystemRoles } from 'librechat-data-provider';
import { tenantStorage, TransactionUnavailableError } from '@librechat/data-schemas';
import type { MCPReviewDetail } from 'librechat-data-provider';
import {
  createMCPPublicationHandler,
  createMCPPublicationSnapshot,
  createMCPReviewHandler,
} from './publication';

const server = { type: 'streamable-http', url: 'https://example.test/mcp?region=us' };
const application = 'a'.repeat(24);

function fixture(role = SystemRoles.ADMIN, tenantId = 'tenant-a', requestTenant = tenantId) {
  const detail: MCPReviewDetail = {
    id: application,
    publisher: 'b'.repeat(24),
    serverName: 'original',
    config: { ...server, type: 'streamable-http' },
    status: 'pending',
    submittedAt: new Date().toISOString(),
  };
  const storage = {
    getMCPPublicationCatalog: jest.fn().mockResolvedValue({ listed: [], originals: {} }),
    findMCPPublicationSource: jest.fn(),
    getMCPPublicationStatus: jest.fn(),
    submitMCPPublication: jest.fn(),
    withdrawMCPPublication: jest.fn(),
    listMCPReviews: jest.fn().mockResolvedValue({ entries: [], pendingCount: 0, after: null }),
    getMCPReview: jest.fn().mockResolvedValue(detail),
    reviewMCPPublication: jest.fn().mockResolvedValue({ ok: true }),
  };
  const invalidate = jest.fn().mockResolvedValue(undefined);
  const resolveConfigNames = jest.fn().mockResolvedValue(['configured_name']);
  const deps = { storage, invalidate, resolveConfigNames };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { user: { id: 'c'.repeat(24), tenantId, role } });
    tenantStorage.run({ tenantId: requestTenant }, next);
  });
  app.get('/review', createMCPReviewHandler('list', deps));
  app.get('/review/:application', createMCPReviewHandler('detail', deps));
  app.post('/review/:application', createMCPReviewHandler('review', deps));
  app.get('/publications', createMCPPublicationHandler('catalog', storage));
  return { app, detail, ...deps };
}

describe('MCP publication catalog', () => {
  it('uses the signed-in publisher and tenant for a regular user', async () => {
    const { app, storage } = fixture(SystemRoles.USER);
    const catalog = { listed: ['a'.repeat(24)], originals: { ['b'.repeat(24)]: 'pending' } };
    storage.getMCPPublicationCatalog.mockResolvedValueOnce(catalog);
    await request(app)
      .get('/publications?tenantId=tenant-b&publisher=another')
      .expect('Cache-Control', 'no-store')
      .expect(200, catalog);
    expect(storage.getMCPPublicationCatalog).toHaveBeenCalledWith({
      publisher: 'c'.repeat(24),
      tenantId: 'tenant-a',
    });
    expect(storage.findMCPPublicationSource).not.toHaveBeenCalled();
  });

  it('rejects a tenant mismatch before reading publication data', async () => {
    const { app, storage } = fixture(SystemRoles.USER, 'tenant-a', 'tenant-b');
    await request(app).get('/publications').expect(403);
    expect(storage.getMCPPublicationCatalog).not.toHaveBeenCalled();
  });
});

describe('MCP review endpoints', () => {
  it.each([SystemRoles.USER, SystemRoles.ADMIN])(
    'rejects non-admin and tenant mismatch (%s)',
    async (role) => {
      const { app, storage } = fixture(
        role,
        'tenant-a',
        role === SystemRoles.USER ? 'tenant-a' : 'tenant-b',
      );
      await request(app).get('/review?status=pending').expect(403);
      await request(app).get(`/review/${application}`).expect(403);
      await request(app).post(`/review/${application}`).send({ status: 'approved' }).expect(403);
      expect(storage.listMCPReviews).not.toHaveBeenCalled();
      expect(storage.getMCPReview).not.toHaveBeenCalled();
      expect(storage.reviewMCPPublication).not.toHaveBeenCalled();
    },
  );

  it('uses the authenticated tenant for list and detail', async () => {
    const { app, storage, detail } = fixture();
    await request(app).get(`/review?status=approved&after=${application}`).expect(200);
    expect(storage.listMCPReviews).toHaveBeenCalledWith('tenant-a', 'approved', application);
    const result = await request(app)
      .get(`/review/${application}`)
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(result.body).toEqual(detail);
    expect(storage.getMCPReview).toHaveBeenCalledWith('tenant-a', application);
    storage.getMCPReview.mockResolvedValueOnce(null);
    await request(app).get(`/review/${application}`).expect(404);
  });

  it('validates review parameters and persists a trimmed reason', async () => {
    const { app, storage, invalidate, resolveConfigNames } = fixture();
    await request(app).get('/review?status=withdrawn').expect(400);
    await request(app).get('/review/invalid').expect(404);
    await request(app)
      .post(`/review/${application}`)
      .send({ status: 'approved', tenantId: 'tenant-b' })
      .expect(400);
    await request(app)
      .post(`/review/${application}`)
      .send({ status: 'rejected', reason: 'a'.repeat(1001) })
      .expect(400);
    expect(storage.reviewMCPPublication).not.toHaveBeenCalled();
    await request(app)
      .post(`/review/${application}`)
      .send({ status: 'rejected', reason: '  Review notes  ' })
      .expect(204);
    expect(storage.reviewMCPPublication).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-a',
        reviewer: 'c'.repeat(24),
        decision: { status: 'rejected', reason: 'Review notes' },
      }),
    );
    expect(resolveConfigNames).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('reports repeated review as a conflict and invalidates only a committed copy', async () => {
    const { app, storage, invalidate } = fixture();
    const approve = () => request(app).post(`/review/${application}`).send({ status: 'approved' });
    storage.reviewMCPPublication.mockResolvedValueOnce({ ok: false, code: 'not_pending' });
    await approve().expect(409, { code: 'mcp_review_not_pending' });
    expect(invalidate).not.toHaveBeenCalled();
    storage.reviewMCPPublication.mockResolvedValueOnce({
      ok: true,
      platform: { id: 'copy', serverName: 'published' },
    });
    await approve().expect(204);
    expect(invalidate).toHaveBeenCalledWith('published');
  });

  it('reports a database without transaction support', async () => {
    const { app, storage, invalidate } = fixture();
    storage.reviewMCPPublication.mockRejectedValueOnce(new TransactionUnavailableError());
    await request(app)
      .post(`/review/${application}`)
      .send({ status: 'approved' })
      .expect(503, { code: 'mcp_review_transactions_required' });
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe('MCP publication snapshot', () => {
  it('preserves a credential-free remote server', () => {
    expect(createMCPPublicationSnapshot('example', server)).toEqual({
      snapshot: { serverName: 'example', config: server },
    });
  });

  it('preserves per-user key settings and declared header templates', () => {
    const config = {
      ...server,
      apiKey: { source: 'user', authorization_type: 'bearer' },
      headers: { Authorization: 'Bearer {{USER_KEY}}', 'X-Region': 'us' },
      customUserVars: { USER_KEY: { title: 'API key', description: 'Your API key' } },
    };
    expect(createMCPPublicationSnapshot('example', { ...config, access_token: 'private' })).toEqual(
      { snapshot: { serverName: 'example', config } },
    );
  });

  it('preserves public OAuth settings for independent authorization', () => {
    const config = {
      ...server,
      oauth: {
        client_id: 'public-client',
        authorization_url: 'https://example.test/authorize?region=us',
        token_url: 'https://example.test/token',
        token_endpoint_auth_methods_supported: ['none'],
      },
    };
    expect(createMCPPublicationSnapshot('example', config)).toEqual({
      snapshot: { serverName: 'example', config },
    });
  });

  it.each([
    [{ apiKey: { source: 'admin', authorization_type: 'bearer', key: 'secret' } }, 'service_key'],
    [
      {
        oauth: {
          client_id: 'client',
          client_secret: 'secret',
          authorization_url: 'https://example.test/authorize',
          token_url: 'https://example.test/token',
        },
      },
      'client_secret',
    ],
    [{ headers: { 'X-API-Key': 'private' } }, 'sensitive_header'],
    [{ headers: { Authorization: 'Bearer {{UNDECLARED}}' } }, 'sensitive_header'],
    [{ oauth_headers: { Cookie: 'session=private' } }, 'sensitive_header'],
    [{ url: 'https://example.test/mcp?access%5Ftoken=private' }, 'unsafe_config'],
    [{ proxy: 'https://user:password@proxy.test' }, 'unsafe_config'],
    [{ headers: { 'X-Custom': '${SERVICE_SECRET}' } }, 'unsafe_config'],
  ])('rejects credential-bearing settings (%j)', (settings, reason) => {
    expect(createMCPPublicationSnapshot('example', { ...server, ...settings })).toEqual({
      code: `mcp_publish_${reason}`,
    });
  });
});
