import { createMCPPublicationSnapshot } from './publication';

const server = { type: 'streamable-http', url: 'https://example.test/mcp?region=us' };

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
