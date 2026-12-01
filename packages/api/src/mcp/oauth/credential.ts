import { createHash } from 'node:crypto';
import type { TokenMethods } from '@librechat/data-schemas';
import type { ParsedServerConfig } from '../types';
import { isGeneratedUserApiKeyVariable } from '../headers';

type Storage = Pick<TokenMethods, 'findToken' | 'createToken' | 'updateToken' | 'deleteTokens'>;

export function mcpCredentialServer(server: string, revision?: string): string {
  return revision ? `${server}:revision:${revision}` : server;
}

/** Keeps all credential writes for an admitted connection in its own revision, including late OAuth callbacks. */
export function scopeMCPTokenMethods<T extends Partial<Storage>>(
  methods: T,
  server: string,
  revision?: string,
): T {
  if (!revision) return methods;
  const prefix = `mcp:${server}`;
  const scoped = `mcp:${mcpCredentialServer(server, revision)}`;
  const query = <Q extends { identifier?: string | RegExp | null }>(value: Q): Q => {
    const id = value.identifier;
    return typeof id === 'string' && (id === prefix || id.startsWith(`${prefix}:`))
      ? { ...value, identifier: `${scoped}${id.slice(prefix.length)}` }
      : value;
  };
  const { findToken, createToken, updateToken, deleteTokens } = methods;
  return {
    ...methods,
    ...(findToken && {
      findToken: (...[filter, options]: Parameters<Storage['findToken']>) =>
        findToken(query(filter), options),
    }),
    ...(createToken && {
      createToken: (data: Parameters<Storage['createToken']>[0]) => createToken(query(data)),
    }),
    ...(updateToken && {
      updateToken: (...[filter, update]: Parameters<Storage['updateToken']>) =>
        updateToken(query(filter), update),
    }),
    ...(deleteTokens && {
      deleteTokens: (filter: Parameters<Storage['deleteTokens']>[0]) => deleteTokens(query(filter)),
    }),
  } as T;
}

/** User-entered values are keyed by their variable name. Old values must not satisfy a new definition. */
export function scopeMCPUserVars(config: ParsedServerConfig): ParsedServerConfig {
  if (!config.credentialRevision || !config.customUserVars) return config;
  const revision = config.credentialRevision;
  const names = new Map(
    Object.keys(config.customUserVars).map((name) => [
      name,
      isGeneratedUserApiKeyVariable(name)
        ? `MCP_API_KEY_${createHash('sha256').update(`${name}:${revision}`).digest('hex')}`
        : `${name}_REV_${revision}`,
    ]),
  );
  const values = (headers: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(headers).map(([name, value]) => [
        name,
        value.replace(/\{\{([^{}]+)\}\}/g, (match, key: string) =>
          names.has(key) ? `{{${names.get(key)}}}` : match,
        ),
      ]),
    );
  return {
    ...config,
    customUserVars: Object.fromEntries(
      Object.entries(config.customUserVars).map(([name, value]) => [
        names.get(name) ?? name,
        value,
      ]),
    ),
    ...(config.oauth_headers && { oauth_headers: values(config.oauth_headers) }),
    ...('headers' in config && config.headers && { headers: values(config.headers) }),
    ...('requestHeaders' in config &&
      config.requestHeaders && { requestHeaders: values(config.requestHeaders) }),
  };
}
