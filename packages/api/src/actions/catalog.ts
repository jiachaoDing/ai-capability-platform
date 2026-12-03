import { z } from 'zod';
import { createHash } from 'node:crypto';
import { getTenantId, logger, SYSTEM_TENANT_ID } from '@librechat/data-schemas';
import {
  AuthTypeEnum,
  AuthorizationTypeEnum,
  Permissions,
  PermissionTypes,
  SystemRoles,
  catalogActionId,
  catalogActionTool,
  isReservedActionHeader,
  openapiToFunction,
  validateAndParseOpenAPISpec,
} from 'librechat-data-provider';
import type {
  ActionCatalogMethods,
  ActionCatalogRecord,
  ActionCatalogVersion,
} from '@librechat/data-schemas';
import type { ActionMetadata, CatalogAction, CatalogActionReview } from 'librechat-data-provider';
import type { Request, RequestHandler } from 'express';
import type { ServerRequest } from '~/types';
import { decryptSensitiveValue, encryptSensitiveValue } from './crypto';
import { checkAccessWithRequestCache } from '~/middleware/access';
import { blockFilteredActionProjection } from './protection';
import { getSafeErrorMetadata } from '~/utils/errors';
import { isActionDomainAllowed } from '~/auth/domain';

const id = /^[dp][0-9a-f]{24}$/;
const requestId = /^[0-9a-f]{24}$/;
const key = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^[\x21-\x7e]+$/);
const input = z
  .object({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(2000),
    spec: z.string().min(1).max(250_000),
    auth: z.enum(['none', 'author', 'user']),
    scheme: z.nativeEnum(AuthorizationTypeEnum).optional(),
    header: z.string().max(100).optional(),
    key: key.optional(),
    version: z.number().int().positive().optional(),
  })
  .strict();
const connection = z.object({ key, version: z.number().int().positive() }).strict();
const decision = z.discriminatedUnion('approve', [
  z.object({ approve: z.literal(true) }).strict(),
  z.object({ approve: z.literal(false), reason: z.string().trim().min(1).max(2000) }).strict(),
]);
const methods = /^(?:get|put|post|delete|options|head|patch|trace)$/;

function actor(req: Request) {
  const user = req.user as ServerRequest['user'] | undefined;
  const tenant = getTenantId() || null;
  if (user?.id && tenant !== SYSTEM_TENANT_ID && (user.tenantId || null) === tenant) return user;
}

function metadata(version: ActionCatalogVersion, secret?: string): ActionMetadata {
  return {
    domain: version.url,
    raw_spec: version.spec,
    auth: {
      type: version.auth === 'none' ? AuthTypeEnum.None : AuthTypeEnum.ServiceHttp,
      authorization_type: version.scheme,
      custom_auth_header: version.header,
    },
    ...(secret && { api_key: secret }),
  };
}

function visible({ secret: _secret, binding: _binding, ...version }: ActionCatalogVersion) {
  return version;
}

function status(record: ActionCatalogRecord): CatalogAction['status'] {
  if (record.pending) return 'pending';
  if (record.reason) return 'rejected';
  return record.live ? 'approved' : 'draft';
}

function selectVersion(record: ActionCatalogRecord | undefined, id: string, user: string) {
  if (id[0] === 'p') return record?.live;
  return record?.author === user ? record?.draft : undefined;
}

function present(
  record: ActionCatalogRecord,
  privateVersion: boolean,
  keys: Awaited<ReturnType<ActionCatalogMethods['findCatalogActionKeys']>>,
): CatalogAction | undefined {
  const version = privateVersion ? record.draft : record.live;
  if (!version) return;
  const identifier = `${privateVersion ? 'd' : 'p'}${record.id}`;
  return {
    ...visible(version),
    id: identifier,
    private: privateVersion,
    configured:
      version.auth === 'none' ||
      version.auth === 'author' ||
      (version.auth === 'user' &&
        keys.some((entry) => entry.action === identifier && entry.binding === version.binding)),
    version: privateVersion ? record.revision : (record.version ?? 1),
    ...(privateVersion && {
      status: status(record),
      reason: record.reason,
      request: record.pending?.id,
      published: record.live ? `p${record.id}` : undefined,
    }),
  };
}

async function parse(
  data: z.infer<typeof input>,
  config: ServerRequest['config'],
  previous?: ActionCatalogVersion,
): Promise<ActionCatalogVersion | undefined> {
  const parsed = validateAndParseOpenAPISpec(data.spec);
  if (!parsed.spec || !parsed.serverUrl || typeof parsed.serverUrl !== 'string') return;
  let url: URL;
  try {
    url = new URL(parsed.serverUrl);
  } catch {
    return;
  }
  const auth = data.auth;
  const scheme = auth === 'none' ? undefined : data.scheme;
  const header = scheme === AuthorizationTypeEnum.Custom ? data.header?.toLowerCase() : undefined;
  if (
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /[{}]/.test(parsed.serverUrl) ||
    (auth !== 'none' && (url.protocol !== 'https:' || !scheme)) ||
    (scheme === AuthorizationTypeEnum.Custom &&
      (!header || !/^[a-z0-9!#$%&'*+.^_`|~-]+$/.test(header) || isReservedActionHeader(header))) ||
    (data.key &&
      (auth !== 'author' ||
        data.spec.includes(data.key) ||
        data.name.includes(data.key) ||
        data.description.includes(data.key)))
  )
    return;
  if (
    !(await isActionDomainAllowed(
      url.href,
      config?.actions?.allowedDomains,
      config?.actions?.allowedAddresses,
    ))
  )
    return;

  let operations: string[];
  try {
    for (const [path, item] of Object.entries(parsed.spec.paths)) {
      if (
        !path.startsWith('/') ||
        /[\\?#]/.test(path) ||
        !item ||
        !Object.keys(item).every((method) => methods.test(method))
      )
        return;
    }
    const { functionSignatures } = openapiToFunction(parsed.spec, true);
    operations = functionSignatures.map(({ name }) => name);
  } catch {
    return;
  }
  if (
    operations.length === 0 ||
    operations.some(
      (name) =>
        !/^[a-zA-Z0-9_-]+$/.test(name) ||
        Object.prototype.hasOwnProperty.call(Object.prototype, name),
    ) ||
    new Set(operations.map((name) => catalogActionTool('d' + '0'.repeat(24), name))).size !==
      operations.length
  )
    return;

  const binding =
    auth === 'none'
      ? undefined
      : createHash('sha256')
          .update(JSON.stringify([url.href, auth, scheme, header]))
          .digest('hex');
  let secret: string | undefined;
  if (auth === 'author') {
    if (data.key) secret = await encryptSensitiveValue(data.key);
    else if (previous?.binding === binding) secret = previous?.secret;
  }
  if (auth === 'author' && !secret) return;
  if (!data.key && secret) {
    const retained = await decryptSensitiveValue(secret);
    if ([data.name, data.description, data.spec].some((value) => value.includes(retained))) return;
  }
  return {
    name: data.name,
    description: data.description,
    spec: data.spec,
    url: url.href,
    auth,
    scheme,
    header,
    operations,
    binding,
    secret,
  };
}

export async function loadCatalogActionSets(
  req: Request,
  tools: string[],
  storage: ActionCatalogMethods &
    Pick<Parameters<typeof checkAccessWithRequestCache>[0], 'getRoleByName'>,
): Promise<Array<{ action_id: string; catalogAction: true; metadata: ActionMetadata }>> {
  const ids = [...new Set(tools.flatMap((tool) => catalogActionId(tool) ?? []))];
  const user = actor(req);
  if (
    !user ||
    ids.length === 0 ||
    !(await checkAccessWithRequestCache({
      req,
      user,
      permissionType: PermissionTypes.AGENTS,
      permissions: [Permissions.USE],
      getRoleByName: storage.getRoleByName,
    }))
  )
    return [];
  const [records, keys] = await Promise.all([
    storage.findCatalogActions(user.id, [...new Set(ids.map((value) => value.slice(1)))]),
    storage.findCatalogActionKeys(user.id, ids),
  ]);
  const indexed = new Map(records.map((record) => [record.id, record]));
  return ids.flatMap((identifier) => {
    const record = indexed.get(identifier.slice(1));
    const version = selectVersion(record, identifier, user.id);
    if (!version) return [];
    const secret =
      version.auth === 'author'
        ? version.secret
        : keys.find((entry) => entry.action === identifier && entry.binding === version.binding)
            ?.secret;
    if (version.auth !== 'none' && !secret) return [];
    return [{ action_id: identifier, catalogAction: true, metadata: metadata(version, secret) }];
  });
}

/** An upstream can echo a credential in its response body. */
export function redactCatalogActionOutput(output: string, key: string): string {
  const values = new Set([
    key,
    JSON.stringify(key).slice(1, -1),
    encodeURIComponent(key),
    Buffer.from(key).toString('base64'),
  ]);
  for (const value of values) output = output.replaceAll(value, '[redacted]');
  return output;
}

type Route =
  | 'list'
  | 'detail'
  | 'create'
  | 'edit'
  | 'submit'
  | 'withdraw'
  | 'unpublish'
  | 'connect'
  | 'disconnect'
  | 'reviews'
  | 'decide';

export function createActionCatalogHandler(
  route: Route,
  storage: ActionCatalogMethods,
): RequestHandler {
  return async (req, res) => {
    const user = actor(req);
    const json = (body: unknown, status = 200) => {
      res.status(status).json(body);
    };
    const done = () => {
      res.status(204).end();
    };
    const fail = (status: number, code: string) => json({ code }, status);
    if (!user || ((route === 'reviews' || route === 'decide') && user.role !== SystemRoles.ADMIN)) {
      return fail(403, 'action_catalog_forbidden');
    }
    res.set('Cache-Control', 'no-store');
    const config = (req as ServerRequest).config;
    try {
      if (route === 'reviews') {
        const records = await storage.listCatalogActionReviews();
        return json(
          records.flatMap(({ id, author, pending }): CatalogActionReview[] =>
            pending
              ? [
                  {
                    ...visible(pending.version),
                    id: `d${id}`,
                    author,
                    request: pending.id,
                    submittedAt: pending.submittedAt.toISOString(),
                  },
                ]
              : [],
          ),
        );
      }
      if (route === 'list') {
        const records = await storage.findCatalogActions(user.id);
        const keys = await storage.findCatalogActionKeys(
          user.id,
          records.flatMap((record) =>
            [
              record.author === user.id && record.draft.auth === 'user' ? `d${record.id}` : '',
              record.live?.auth === 'user' ? `p${record.id}` : '',
            ].filter(Boolean),
          ),
        );
        return json(
          records.flatMap((record) =>
            [
              record.author === user.id ? present(record, true, keys) : undefined,
              present(record, false, keys),
            ].filter((value): value is CatalogAction => value != null),
          ),
        );
      }

      const identifier = typeof req.params.id === 'string' ? req.params.id : '';
      const request = typeof req.params.request === 'string' ? req.params.request : '';
      const source = identifier.slice(1);
      if (route !== 'create' && !id.test(identifier)) return fail(404, 'action_catalog_missing');
      if ((route === 'decide' || route === 'withdraw') && !requestId.test(request))
        return fail(404, 'action_catalog_missing');
      if (route === 'unpublish') {
        const removed =
          identifier[0] === 'd' && (await storage.unpublishCatalogAction(user.id, source));
        return removed ? done() : fail(404, 'action_catalog_missing');
      }
      if (route === 'disconnect') {
        await storage.unsetCatalogActionKey(user.id, identifier);
        return done();
      }
      if (route === 'decide') {
        const parsed = decision.safeParse(req.body);
        if (!parsed.success || identifier[0] !== 'd') return fail(400, 'action_catalog_invalid');
        const record = await storage.findCatalogActionReview(source, request);
        const version = record?.pending?.version;
        if (!version) return fail(404, 'action_catalog_missing');
        if (
          parsed.data.approve &&
          !(await isActionDomainAllowed(
            version.url,
            config?.actions?.allowedDomains,
            config?.actions?.allowedAddresses,
          ))
        ) {
          return fail(400, 'action_catalog_invalid');
        }
        const approved = parsed.data.approve;
        if (
          approved &&
          blockFilteredActionProjection(config?.filters, res, { metadata: metadata(version) })
        )
          return;
        const saved = await storage.decideCatalogAction(
          source,
          request,
          approved ? { live: version } : { reason: parsed.data.reason },
        );
        return saved ? done() : fail(409, 'action_catalog_conflict');
      }
      const record =
        route === 'create' ? undefined : (await storage.findCatalogActions(user.id, [source]))[0];
      const owner = identifier[0] === 'd' && record?.author === user.id;
      const version = selectVersion(record, identifier, user.id);
      if (route === 'detail') {
        if (!record || !version) return fail(404, 'action_catalog_missing');
        if (blockFilteredActionProjection(config?.filters, res, { metadata: metadata(version) }))
          return;
        const keys =
          version.auth === 'user' ? await storage.findCatalogActionKeys(user.id, [identifier]) : [];
        return json(present(record, owner, keys));
      }
      if (route === 'connect') {
        if (version?.auth !== 'user' || !version.binding || !record)
          return fail(404, 'action_catalog_missing');
        const parsed = connection.safeParse(req.body);
        if (!parsed.success) return fail(400, 'action_catalog_invalid');
        if (parsed.data.version !== (owner ? record.revision : record.version))
          return fail(409, 'action_catalog_conflict');
        await storage.setCatalogActionKey(
          user.id,
          identifier,
          version.binding,
          await encryptSensitiveValue(parsed.data.key),
        );
        return done();
      }
      if (route !== 'create' && (!owner || !record || !version))
        return fail(404, 'action_catalog_missing');
      if (route === 'withdraw') {
        const saved = await storage.withdrawCatalogAction(user.id, source, request);
        return saved ? done() : fail(409, 'action_catalog_conflict');
      }
      if (route === 'submit' && record && version) {
        if (blockFilteredActionProjection(config?.filters, res, { metadata: metadata(version) }))
          return;
        const expected = z.number().int().positive().safeParse(req.body?.version);
        if (!expected.success || expected.data !== record.revision)
          return fail(409, 'action_catalog_conflict');
        const saved = await storage.submitCatalogAction(user.id, source, expected.data, version);
        return saved ? done() : fail(409, 'action_catalog_conflict');
      }
      const parsed = input.safeParse(req.body);
      if (!parsed.success) return fail(400, 'action_catalog_invalid');
      const draft = await parse(parsed.data, config, version);
      if (!draft) return fail(400, 'action_catalog_invalid');
      if (
        blockFilteredActionProjection(config?.filters, res, {
          metadata: metadata(draft, parsed.data.key),
        })
      )
        return;
      if (route === 'create') {
        const created = await storage.createCatalogAction(user.id, draft);
        return json(present(created, true, []), 201);
      }
      if (!record || !parsed.data.version) return fail(409, 'action_catalog_conflict');
      const saved = await storage.editCatalogAction(user.id, source, parsed.data.version, draft);
      return saved ? json(present(saved, true, [])) : fail(409, 'action_catalog_conflict');
    } catch (error) {
      logger.error('[Action catalog] Request failed', { route, ...getSafeErrorMetadata(error) });
      return fail(500, 'action_catalog_failed');
    }
  };
}
