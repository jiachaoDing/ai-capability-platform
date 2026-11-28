import { MCPOptionsSchema } from 'librechat-data-provider';
import { logger, getTenantId, SYSTEM_TENANT_ID } from '@librechat/data-schemas';
import type { MCPPublicationMethods } from '@librechat/data-schemas';
import type { MCPOptions } from 'librechat-data-provider';
import type { RequestHandler } from 'express';
import type { ServerRequest } from '~/types/http';
import { getSafeErrorMetadata } from '~/utils/errors';

const secret =
  /authorization|cookie|credential|password|passphrase|secret|signature|token|api.?key|(?:^|[-_])(?:auth|key|sig|session|passwd)$|^x[-_]amz[-_]/i;
const reference = /\$\{[^}]+\}/;
const credentialValue =
  /^(?:bearer|basic|digest)\s+\S|^eyJ[\w-]+\.[\w-]+\.|^(?:sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-)/i;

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
  if (JSON.stringify(raw)?.match(reference)) {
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

export function createMCPPublicationHandler(
  action: 'query' | 'submit' | 'withdraw',
  storage: MCPPublicationMethods,
): RequestHandler {
  return async (req, res) => {
    const user = req.user as
      | Pick<NonNullable<ServerRequest['user']>, 'id' | 'tenantId'>
      | undefined;
    const { source, application } = req.params;
    const tenantId = getTenantId() || null;
    const isId = (value: unknown): value is string =>
      typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
    if (
      !user?.id ||
      !isId(user.id) ||
      tenantId === SYSTEM_TENANT_ID ||
      (user.tenantId || null) !== tenantId
    ) {
      res.status(403).json({ code: 'mcp_publish_forbidden' });
      return;
    }
    if (!isId(source) || (action === 'withdraw' && !isId(application))) {
      res.status(404).json({ code: 'mcp_publish_not_found' });
      return;
    }
    const scope = { source, publisher: user.id, tenantId };
    try {
      const server = await storage.findMCPPublicationSource(scope);
      if (!server) {
        res.status(404).json({ code: 'mcp_publish_not_found' });
        return;
      }
      if (action === 'query') {
        res.json({ pending: await storage.getPendingMCPPublication(scope) });
        return;
      }
      if (action === 'withdraw') {
        if (!isId(application) || !(await storage.withdrawMCPPublication(scope, application))) {
          res.status(409).json({ code: 'mcp_publish_not_pending' });
          return;
        }
        res.json({ pending: null });
        return;
      }
      const result = createMCPPublicationSnapshot(server.serverName, server.config);
      if ('code' in result) {
        res.status(422).json({ code: result.code });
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
