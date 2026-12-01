import userEvent from '@testing-library/user-event';
import { dataService, PermissionBits } from 'librechat-data-provider';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MCPServerDefinition } from '~/hooks';
import { useMCPServerForm } from '../hooks/useMCPServerForm';
import MCPServerForm from '../MCPServerForm';

const mockSave = jest.fn();
const mockUpdate = jest.fn();
const saveLabel = 'Save';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getMCPPublication: jest.fn(),
      submitMCPPublication: jest.fn(),
    },
  };
});
jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { id: 'owner' } }),
  useHasAccess: () => true,
  useCopyToClipboard: () => () => true,
  useLocalize: () => (key: string, values?: { header?: string }) =>
    values?.header ? `${key} ${values.header}` : key,
  useLocalizedConfig: () => (_value: string | undefined, fallback: string) => fallback,
}));
jest.mock('~/data-provider', () => ({ useGetStartupConfig: () => ({}) }));
jest.mock('~/data-provider/MCP', () => ({
  useCreateMCPServerMutation: () => ({ mutateAsync: mockSave }),
  useUpdateMCPServerMutation: () => ({ mutateAsync: mockUpdate }),
  useDeleteMCPServerMutation: () => ({ mutateAsync: jest.fn() }),
}));
jest.mock('~/components/MCP/Connect', () => () => null);
jest.mock('~/components/MCP/ToolCatalog', () => () => null);

function Editor({ server }: { server?: MCPServerDefinition }) {
  const form = useMCPServerForm({ server });
  return (
    <>
      <MCPServerForm formHook={form} />
      <button type="button" onClick={form.onSubmit}>
        {saveLabel}
      </button>
    </>
  );
}

function editor(server?: MCPServerDefinition) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Editor server={server} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

afterEach(() => jest.clearAllMocks());

it('uses the connection URL, transport and authentication for external access', async () => {
  const url = 'https://provider.example.com/mcp';
  mockUpdate.mockResolvedValue({ serverName: 'provider' });
  const user = editor({
    serverName: 'provider',
    dbId: 'provider-id',
    effectivePermissions: PermissionBits.EDIT,
    config: {
      title: 'Provider',
      type: 'sse',
      url,
      apiKey: { source: 'user', authorization_type: 'custom', custom_header: 'X-Provider-Key' },
    },
  });
  await user.click(screen.getByRole('tab', { name: 'com_ui_hub_connection' }));
  const share = screen.getByRole('checkbox', { name: 'com_ui_hub_external_access' });
  expect(share).not.toBeChecked();
  await user.click(share);
  await user.click(screen.getByRole('tab', { name: 'com_ui_hub_publishing' }));
  const publishing = screen.getByRole('tabpanel', { name: 'com_ui_hub_publishing' });
  expect(
    within(publishing).queryByRole('checkbox', { name: 'com_ui_hub_external_access' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: saveLabel }));
  await waitFor(() =>
    expect(mockUpdate).toHaveBeenCalledWith({
      serverName: 'provider',
      data: {
        config: expect.objectContaining({
          url,
          listing: expect.objectContaining({
            integration: {
              url,
              transport: 'sse',
              authentication: 'com_ui_hub_external_auth_header X-Provider-Key',
            },
          }),
        }),
      },
    }),
  );
});

it('allows a query-bearing connection to be saved privately after external access is turned off', async () => {
  const url = 'https://provider.example.com/mcp?region=west';
  mockUpdate.mockResolvedValue({ serverName: 'provider' });
  const user = editor({
    serverName: 'provider',
    dbId: 'provider-id',
    effectivePermissions: PermissionBits.EDIT,
    config: { title: 'Provider', type: 'streamable-http', url },
  });
  await user.click(screen.getByRole('tab', { name: 'com_ui_hub_connection' }));
  const share = screen.getByRole('checkbox', { name: 'com_ui_hub_external_access' });
  await user.click(share);
  await user.click(screen.getByRole('button', { name: saveLabel }));
  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_hub_public_url_invalid');
  expect(mockUpdate).not.toHaveBeenCalled();
  await user.click(share);
  await user.click(screen.getByRole('button', { name: saveLabel }));
  await waitFor(() =>
    expect(mockUpdate).toHaveBeenCalledWith({
      serverName: 'provider',
      data: {
        config: expect.objectContaining({
          url,
          listing: { overview: '', useCases: [], examples: [] },
        }),
      },
    }),
  );
});

it('keeps fields through tab changes and saves a private MCP without market copy', async () => {
  mockSave.mockResolvedValue({
    serverName: 'private',
    type: 'streamable-http',
    url: 'https://example.com/mcp',
  });
  const user = editor();
  await user.type(screen.getByRole('textbox', { name: /com_ui_name/ }), 'Private MCP');
  await user.click(screen.getByRole('tab', { name: 'com_ui_hub_connection' }));
  await user.type(
    screen.getByRole('textbox', { name: /com_ui_mcp_url/ }),
    'https://example.com/mcp',
  );
  await user.click(screen.getByRole('checkbox', { name: /com_ui_trust_app/ }));
  expect(screen.getByText('com_ui_hub_save_before_test')).toBeVisible();
  await user.click(screen.getByRole('tab', { name: 'com_ui_hub_general' }));
  expect(screen.getByRole('textbox', { name: /com_ui_name/ })).toHaveValue('Private MCP');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(mockSave).toHaveBeenCalledWith({
      config: expect.objectContaining({
        title: 'Private MCP',
        url: 'https://example.com/mcp',
        listing: { overview: '', useCases: [], examples: [] },
      }),
    }),
  );
});

it('moves to General and focuses the missing description on a publication attempt', async () => {
  jest.mocked(dataService.getMCPPublication).mockResolvedValue({ pending: null });
  const submit = jest.mocked(dataService.submitMCPPublication);
  const user = editor({
    serverName: 'private',
    dbId: 'private-id',
    effectivePermissions: PermissionBits.EDIT,
    config: { title: 'Private MCP', type: 'streamable-http', url: 'https://example.com/mcp' },
  });
  await user.click(screen.getByRole('tab', { name: 'com_ui_hub_publishing' }));
  await user.click(await screen.findByRole('button', { name: 'com_ui_mcp_publish_submit' }));
  const description = screen.getByRole('textbox', { name: /com_ui_hub_short_description/ });
  await waitFor(() => expect(description).toHaveFocus());
  expect(description).toHaveAttribute('aria-invalid', 'true');
  expect(submit).not.toHaveBeenCalled();
});
