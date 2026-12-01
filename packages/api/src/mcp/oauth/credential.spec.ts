import { scopeMCPTokenMethods, scopeMCPUserVars } from './credential';

it('keeps token reads and late writes bound to the version that initiated the flow', async () => {
  const findToken = jest.fn().mockResolvedValue(null);
  const deleteTokens = jest.fn().mockResolvedValue({});
  const store = { findToken, deleteTokens };
  const old = scopeMCPTokenMethods(store, 'capability', 'revision-one');
  const current = scopeMCPTokenMethods(store, 'capability', 'revision-two');
  const query = { userId: 'consumer', identifier: 'mcp:capability:refresh' };
  await current.findToken(query);
  await old.deleteTokens(query);
  expect(findToken).toHaveBeenCalledWith(
    { ...query, identifier: 'mcp:capability:revision:revision-two:refresh' },
    undefined,
  );
  expect(deleteTokens).toHaveBeenCalledWith({
    ...query,
    identifier: 'mcp:capability:revision:revision-one:refresh',
  });
  expect(scopeMCPTokenMethods(store, 'capability')).toBe(store);
});

it('rotates custom credential fields and every header reference to them', () => {
  const config = scopeMCPUserVars({
    type: 'sse',
    url: 'https://example.com/mcp',
    credentialRevision: 'two',
    customUserVars: { KEY: { title: 'Key', description: 'Provider key' } },
    headers: { Authorization: 'Bearer {{KEY}}' },
    requestHeaders: { 'X-Key': '{{KEY}}' },
    oauth_headers: { Authorization: 'Bearer {{KEY}}' },
  });
  expect(config).toMatchObject({
    customUserVars: { KEY_REV_two: { title: 'Key' } },
    headers: { Authorization: 'Bearer {{KEY_REV_two}}' },
    requestHeaders: { 'X-Key': '{{KEY_REV_two}}' },
    oauth_headers: { Authorization: 'Bearer {{KEY_REV_two}}' },
  });
  expect(config.customUserVars).not.toHaveProperty('KEY');
});
