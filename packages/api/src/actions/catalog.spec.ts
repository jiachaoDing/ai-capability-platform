import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { AuthorizationTypeEnum, SystemRoles, catalogActionTool } from 'librechat-data-provider';
import type { ActionCatalogMethods } from '@librechat/data-schemas';
import type { Request } from 'express';

let mongo: MongoMemoryServer;
let storage: ReturnType<typeof import('@librechat/data-schemas').createMethods>;
let tenantStorage: typeof import('@librechat/data-schemas').tenantStorage;
let handler: typeof import('./catalog').createActionCatalogHandler;
let load: typeof import('./catalog').loadCatalogActionSets;
let decrypt: typeof import('./crypto').decryptSensitiveValue;
let redact: typeof import('./catalog').redactCatalogActionOutput;

const author = { id: 'a'.repeat(24), role: SystemRoles.USER, tenantId: 'one' };
const reader = { id: 'b'.repeat(24), role: SystemRoles.USER, tenantId: 'one' };
const admin = { id: 'c'.repeat(24), role: SystemRoles.ADMIN, tenantId: 'one' };
const url = 'https://example.com/v1';
const spec = JSON.stringify({
  openapi: '3.0.0',
  info: { title: 'Weather', version: '1' },
  servers: [{ url }],
  paths: {
    '/weather': { get: { operationId: 'getWeather', responses: { 200: { description: 'OK' } } } },
  },
});
const draft = { name: 'Weather', description: 'Forecasts', spec };
const authorKey = 'author-fake-test-key';
const readerKey = 'reader-fake-test-key';

beforeAll(async () => {
  process.env.CREDS_KEY ??= '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const db = await import('@librechat/data-schemas');
  ({ tenantStorage } = db);
  ({
    createActionCatalogHandler: handler,
    loadCatalogActionSets: load,
    redactCatalogActionOutput: redact,
  } = await import('./catalog'));
  ({ decryptSensitiveValue: decrypt } = await import('./crypto'));
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  db.createModels(mongoose);
  storage = db.createMethods(mongoose);
  await tenantStorage.run({ tenantId: 'one' }, async () => storage.initializeRoles());
}, 60_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

function app(user: typeof author, methods: ActionCatalogMethods = storage) {
  const service = express();
  service.use(express.json());
  service.use((req, _res, next) => {
    Object.assign(req, { user, config: { actions: { allowedDomains: [url] } } });
    tenantStorage.run({ tenantId: user.tenantId }, next);
  });
  service.post('/', handler('create', methods));
  service.get('/', handler('list', methods));
  service.get('/review', handler('reviews', methods));
  service.post('/review/:id/:request', handler('decide', methods));
  service.get('/:id', handler('detail', methods));
  service.patch('/:id', handler('edit', methods));
  service.post('/:id/submit', handler('submit', methods));
  service.delete('/:id/publication', handler('unpublish', methods));
  service.put('/:id/key', handler('connect', methods));
  service.delete('/:id/key', handler('disconnect', methods));
  return request(service);
}

function sets(user: typeof author, id: string) {
  const req: Request = Object.create(express.request);
  Object.assign(req, { user });
  return tenantStorage.run({ tenantId: user.tenantId }, async () =>
    load(req, [catalogActionTool(id, 'getWeather')], storage),
  );
}

it('keeps author credentials private and publishes the submitted version once', async () => {
  const owner = app(author);
  const reviewer = app(admin);
  const consumer = app(reader);
  const input = { ...draft, auth: 'author', scheme: AuthorizationTypeEnum.Bearer };
  const created = await owner
    .post('/')
    .send({ ...input, key: authorKey })
    .expect(201);
  const { id, version } = created.body;
  const publicId = `p${id.slice(1)}`;
  expect(created.text).not.toContain(authorKey);
  expect(created.body).not.toHaveProperty('secret');
  await consumer.get(`/${id}`).expect(404);
  await consumer.get(`/${publicId}`).expect(404);
  await consumer.get('/review').expect(403);
  expect(await sets(reader, id)).toEqual([]);

  const submissions = await Promise.all([
    owner.post(`/${id}/submit`).send({ version }),
    owner.post(`/${id}/submit`).send({ version }),
  ]);
  expect(submissions.map(({ status }) => status).sort()).toEqual([204, 409]);
  await owner
    .patch(`/${id}`)
    .send({ ...input, version, name: 'Draft changes', key: 'rotated-key' })
    .expect(200);
  const reviews = await reviewer.get('/review').expect(200);
  expect(reviews.text).not.toContain(authorKey);
  expect(reviews.body[0]).toMatchObject({ name: draft.name, auth: 'author' });
  expect(reviews.body[0]).not.toHaveProperty('secret');
  const approval = `/review/${id}/${reviews.body[0].request}`;
  await consumer.post(approval).send({ approve: true }).expect(403);
  await reviewer.post(approval).send({ approve: true }).expect(204);
  await reviewer.post(approval).send({ approve: true }).expect(404);

  const published = await consumer.get(`/${publicId}`).expect(200);
  expect(published.body).toMatchObject({ name: draft.name, auth: 'author', version: 1 });
  expect(published.body).not.toHaveProperty('secret');
  expect(published.text).not.toContain(authorKey);
  const [loaded] = await sets(reader, publicId);
  expect(loaded.metadata.api_key).not.toBe(authorKey);
  expect(await decrypt(loaded.metadata.api_key!)).toBe(authorKey);
  expect(await sets({ ...reader, tenantId: 'two' }, publicId)).toEqual([]);
  await consumer.delete(`/${id}/publication`).expect(404);
  await owner.delete(`/${id}/publication`).expect(204);
  expect(await sets(reader, publicId)).toEqual([]);
});

it('lets the author try a no-auth draft without exposing it to other users', async () => {
  const created = await app(author)
    .post('/')
    .send({ ...draft, auth: 'none' })
    .expect(201);
  expect(created.body.configured).toBe(true);
  const [loaded] = await sets(author, created.body.id);
  expect(loaded.metadata.auth?.type).toBe('none');
  expect(loaded.metadata.api_key).toBeUndefined();
  expect(await sets(reader, created.body.id)).toEqual([]);
});

it('uses each consumer’s key and invalidates access when their key is removed', async () => {
  const owner = app(author);
  const reviewer = app(admin);
  const created = await owner
    .post('/')
    .send({ ...draft, auth: 'user', scheme: AuthorizationTypeEnum.Bearer })
    .expect(201);
  const { id, version } = created.body;
  await owner.post(`/${id}/submit`).send({ version }).expect(204);
  const reviews = await reviewer.get('/review').expect(200);
  const submission = reviews.body.find((entry: { id: string }) => entry.id === id);
  await reviewer.post(`/review/${id}/${submission.request}`).send({ approve: true }).expect(204);

  const publicId = `p${id.slice(1)}`;
  const path = `/${publicId}/key`;
  expect(await sets(reader, publicId)).toEqual([]);
  await app(reader).put(path).send({ key: readerKey, version: 2 }).expect(409);
  await app(reader).put(path).send({ key: readerKey, version: 1 }).expect(204);
  expect(await sets(author, publicId)).toEqual([]);
  const [loaded] = await sets(reader, publicId);
  expect(await decrypt(loaded.metadata.api_key!)).toBe(readerKey);
  const catalog = await app(reader).get('/').expect(200);
  const entry = catalog.body.find((value: { id: string }) => value.id === publicId);
  expect(entry.configured).toBe(true);
  expect(entry).not.toHaveProperty('spec');
  expect(catalog.text).not.toContain(readerKey);
  await app(reader).delete(path).expect(204);
  expect(await sets(reader, publicId)).toEqual([]);
});

it('redacts common credential echoes in an upstream response', () => {
  const secret = 'test+fake/credential';
  const output = [secret, encodeURIComponent(secret), Buffer.from(secret).toString('base64')].join(
    ' ',
  );
  expect(redact(output, secret)).toBe('[redacted] [redacted] [redacted]');
});
