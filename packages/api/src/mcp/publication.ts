import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import {
  logger,
  getTenantId,
  SYSTEM_TENANT_ID,
  TransactionUnavailableError,
} from '@librechat/data-schemas';
import {
  SystemRoles,
  MCPOptionsSchema,
  mcpReviewStatuses,
  normalizeServerName,
  MCP_REVIEW_REASON_LIMIT,
} from 'librechat-data-provider';
import type { MCPPublicationMethods } from '@librechat/data-schemas';
import type { MCPOptions } from 'librechat-data-provider';
import type { Request, RequestHandler } from 'express';
import type { ServerRequest } from '~/types/http';
import { getSafeErrorMetadata } from '~/utils/errors';

const secret =
  /authorization|cookie|credential|password|passphrase|secret|signature|token|api.?key|(?:^|[-_])(?:auth|key|sig|session|passwd)$|^x[-_]amz[-_]/i;
const reference = /\$\{[^}]+\}/;
const credentialValue =
  /^(?:bearer|basic|digest)\s+\S|^eyJ[\w-]+\.[\w-]+\.|^(?:sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-)/i;

const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);

function principal(req: Request) {
  const user = req.user as NonNullable<ServerRequest['user']> | undefined;
  const tenantId = getTenantId() || null;
  return user &&
    isId(user.id) &&
    tenantId !== SYSTEM_TENANT_ID &&
    (user.tenantId || null) === tenantId
    ? { user, tenantId }
    : null;
}

function safeUrl(value: string) {
  if (reference.test(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      ['http:', 'https:', 'ws:', 'wss:', 'socks:', 'socks4:', 'socks5:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !Array.from(url.searchParams).some(
        ([name, value]) =>
          secret.test(name) || reference.test(value) || credentialValue.test(value),
      )
    );
  } catch {
    return false;
  }
}

type Snapshot =
  | { snapshot: { serverName: string; config: MCPOptions } }
  | {
      code:
        | 'mcp_publish_unsupported_config'
        | 'mcp_publish_unsafe_config'
        | 'mcp_publish_service_key'
        | 'mcp_publish_client_secret'
        | 'mcp_publish_sensitive_header';
    };

export function createMCPPublicationSnapshot(serverName: string, raw: unknown): Snapshot {
  const configValues =
    raw && typeof raw === 'object' && 'listing' in raw ? { ...raw, listing: undefined } : raw;
  if (JSON.stringify(configValues)?.match(reference)) {
    return { code: 'mcp_publish_unsafe_config' } as const;
  }
  const parsed = MCPOptionsSchema.safeParse(raw);
  if (!parsed.success || parsed.data.type === 'stdio') {
    return { code: 'mcp_publish_unsupported_config' } as const;
  }
  const config = parsed.data;
  if (config.apiKey && (config.apiKey.source !== 'user' || config.apiKey.key != null)) {
    return { code: 'mcp_publish_service_key' } as const;
  }
  if (config.oauth?.client_secret != null) {
    return { code: 'mcp_publish_client_secret' } as const;
  }
  if (
    config.obo ||
    config.oauth?.grant_types_supported?.includes('client_credentials') ||
    ![
      config.url,
      'proxy' in config ? config.proxy : undefined,
      config.oauth?.authorization_url,
      config.oauth?.token_url,
      config.oauth?.revocation_endpoint,
      config.oauth?.redirect_uri,
      config.iconPath?.includes('://') ? config.iconPath : undefined,
    ].every((url) => url == null || safeUrl(url))
  ) {
    return { code: 'mcp_publish_unsafe_config' } as const;
  }
  const variables = config.customUserVars ?? {};
  const headers = [
    config.oauth_headers,
    'headers' in config ? config.headers : undefined,
    'requestHeaders' in config ? config.requestHeaders : undefined,
  ];
  for (const block of headers) {
    for (const [name, value] of Object.entries(block ?? {})) {
      const variable = /^(?:(?:Bearer|Basic|Digest)\s+)?\{\{([^{}]+)\}\}$/i.exec(value)?.[1];
      if (
        (secret.test(name) ||
          name.toLowerCase() === config.apiKey?.custom_header?.toLowerCase() ||
          credentialValue.test(value)) &&
        !(variable && Object.prototype.hasOwnProperty.call(variables, variable))
      ) {
        return { code: 'mcp_publish_sensitive_header' } as const;
      }
    }
  }
  if (config.apiKey) {
    delete config.apiKey.keyPreview;
  }
  if (config.oauth) {
    delete config.oauth.client_secretPreview;
  }
  return { snapshot: { serverName, config } } as const;
}

function connection(config: MCPOptions) {
  const { title, description, iconPath, listing, ...options } = config;
  void title;
  void description;
  void iconPath;
  void listing;
  return options;
}

export function createMCPPublicationHandler(
  action: 'catalog' | 'query' | 'submit' | 'withdraw',
  storage: MCPPublicationMethods,
): RequestHandler {
  return async (req, res) => {
    const actor = principal(req);
    const { source, application } = req.params;
    if (!actor) {
      res.status(403).json({ code: 'mcp_publish_forbidden' });
      return;
    }
    res.set('Cache-Control', 'no-store');
    try {
      const owner = { publisher: actor.user.id, tenantId: actor.tenantId };
      if (action === 'catalog') {
        res.json(await storage.getMCPPublicationCatalog(owner));
        return;
      }
      if (!isId(source) || (action === 'withdraw' && !isId(application))) {
        res.status(404).json({ code: 'mcp_publish_not_found' });
        return;
      }
      const scope = { ...owner, source };
      const server = await storage.findMCPPublicationSource(scope);
      if (!server) {
        res.status(404).json({ code: 'mcp_publish_not_found' });
        return;
      }
      if (action === 'query') {
        res.json(await storage.getMCPPublicationStatus(scope));
        return;
      }
      if (action === 'withdraw') {
        if (!isId(application) || !(await storage.withdrawMCPPublication(scope, application))) {
          res.status(409).json({ code: 'mcp_publish_not_pending' });
          return;
        }
        res.json(await storage.getMCPPublicationStatus(scope));
        return;
      }
      const result = createMCPPublicationSnapshot(server.serverName, server.config);
      if ('code' in result) {
        res.status(422).json({ code: result.code });
        return;
      }
      const { description, listing } = result.snapshot.config;
      const fields = [
        ...(!description?.trim() ? ['description'] : []),
        ...(!listing?.overview?.trim() ? ['overview'] : []),
      ];
      if (fields.length) {
        res.status(422).json({ code: 'mcp_publish_missing_listing', fields });
        return;
      }
      const pending = await storage.submitMCPPublication(scope, result.snapshot);
      if (!pending) {
        res.status(409).json({ code: 'mcp_publish_already_pending' });
        return;
      }
      res.status(201).json({ pending });
    } catch (error) {
      logger.error('[MCP publication] Request failed', getSafeErrorMetadata(error));
      res.status(500).json({ code: 'mcp_publish_failed' });
    }
  };
}

const filters = z.object({
  status: z.enum(mcpReviewStatuses),
  after: z.string().refine(isId).optional(),
});
const decisions = z.discriminatedUnion('status', [
  z.object({ status: z.literal('approved') }).strict(),
  z
    .object({
      status: z.literal('rejected'),
      reason: z.string().trim().max(MCP_REVIEW_REASON_LIMIT).optional(),
    })
    .strict(),
]);

interface ReviewDeps {
  storage: Pick<MCPPublicationMethods, 'listMCPReviews' | 'getMCPReview' | 'reviewMCPPublication'>;
  resolveConfigNames: (req: Request) => Promise<string[]>;
  invalidate: (serverName: string) => Promise<void>;
}

export function createMCPReviewHandler(
  action: 'list' | 'detail' | 'review',
  { storage, resolveConfigNames, invalidate }: ReviewDeps,
): RequestHandler {
  return async (req, res) => {
    const actor = principal(req);
    if (actor?.user.role !== SystemRoles.ADMIN) {
      res.status(403).json({ code: 'mcp_review_forbidden' });
      return;
    }
    res.set('Cache-Control', 'no-store');
    const { tenantId, user } = actor;
    try {
      if (action === 'list') {
        const query = filters.safeParse(req.query);
        if (!query.success) {
          res.status(400).json({ code: 'mcp_review_invalid_request' });
          return;
        }
        res.json(await storage.listMCPReviews(tenantId, query.data.status, query.data.after));
        return;
      }

      const { application } = req.params;
      if (!isId(application)) {
        res.status(404).json({ code: 'mcp_review_not_found' });
        return;
      }
      if (action === 'detail') {
        const record = await storage.getMCPReview(tenantId, application);
        if (!record) {
          res.status(404).json({ code: 'mcp_review_not_found' });
          return;
        }
        const result = createMCPPublicationSnapshot(record.serverName, record.config);
        if ('code' in result) {
          res.status(422).json({ code: 'mcp_review_invalid_snapshot' });
          return;
        }
        res.json({ ...record, config: result.snapshot.config });
        return;
      }

      const decision = decisions.safeParse(req.body);
      if (!decision.success) {
        res.status(400).json({ code: 'mcp_review_invalid_request' });
        return;
      }
      const names = decision.data.status === 'approved' ? await resolveConfigNames(req) : [];
      const result = await storage.reviewMCPPublication({
        id: application,
        tenantId,
        reviewer: user.id,
        decision: decision.data,
        changesConnection: (previous, next) =>
          !isDeepStrictEqual(connection(previous), connection(next)),
        reservedServerNames: [...names, ...names.map(normalizeServerName)],
        prepare: ({ serverName, config }) => {
          const snapshot = createMCPPublicationSnapshot(serverName, config);
          return 'code' in snapshot ? null : snapshot.snapshot.config;
        },
      });
      if (!result.ok) {
        const status = {
          not_found: 404,
          not_pending: 409,
          invalid_snapshot: 422,
          platform_missing: 409,
        }[result.code];
        res.status(status).json({ code: `mcp_review_${result.code}` });
        return;
      }
      if (result.platform) {
        try {
          await invalidate(result.platform.serverName);
        } catch (error) {
          logger.error('[MCP review] Cache invalidation failed', getSafeErrorMetadata(error));
        }
      }
      res.status(204).end();
    } catch (error) {
      if (error instanceof TransactionUnavailableError) {
        res.status(503).json({ code: 'mcp_review_transactions_required' });
        return;
      }
      logger.error('[MCP review] Request failed', getSafeErrorMetadata(error));
      res.status(500).json({ code: 'mcp_review_failed' });
    }
  };
}
