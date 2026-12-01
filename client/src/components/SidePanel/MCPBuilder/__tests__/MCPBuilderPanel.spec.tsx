import { MemoryRouter } from 'react-router-dom';
import { dataService, QueryKeys } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { MCPPublicationCatalog, MCPServerDBObjectResponse } from 'librechat-data-provider';
import MCPBuilderPanel from '../MCPBuilderPanel';

const config = { type: 'streamable-http', url: 'https://example.test/mcp' } as const;
const servers: MCPServerDBObjectResponse[] = [
  { ...config, serverName: 'echo-copy', title: 'Echo', dbId: 'copy', source: 'user' },
  { ...config, serverName: 'operator', title: 'Operator', source: 'yaml' },
  { ...config, serverName: 'echo-original', title: 'Echo', dbId: 'original', source: 'user' },
  { ...config, serverName: 'workspace', title: 'Workspace', source: 'config' },
  { ...config, serverName: 'agent-only', title: 'Agent only', dbId: 'agent', consumeOnly: true },
];
const publication: MCPPublicationCatalog = {
  listed: ['copy'],
  originals: { original: 'approved' },
};
let mockServers = servers;
let mockExpanded = true;
let mockCanUse = true;

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: { ...actual.dataService, getMCPPublicationCatalog: jest.fn() },
  };
});

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  useRecoilValue: () => mockExpanded,
}));
jest.mock('~/store', () => ({ __esModule: true, default: {} }));
jest.mock('../MCPAdminSettings', () => () => null);
jest.mock('../MCPServerDialog', () => () => null);
jest.mock('~/components/MCP/MCPConfigDialog', () => () => null);
jest.mock('~/components/MCP/McpOAuthDialog', () => () => null);
jest.mock('~/hooks/MCP/useMCPRefresh', () => ({ useMCPRefresh: jest.fn() }));

jest.mock('~/hooks', () => {
  const translations = jest.requireActual('~/locales/en/translation.json');
  const { Permissions } = jest.requireActual('librechat-data-provider');
  return {
    activateCatalog: jest.fn(),
    useLocalize: () => (key: string) => translations[key] ?? key,
    useAuthContext: () => ({ user: { id: 'user', tenantId: 'tenant' } }),
    useHasAccess: ({ permission }: { permission: string }) =>
      permission === Permissions.USE && mockCanUse,
    useScrollFade: () => ({ attach: () => {}, hasMore: false }),
    useMCPServerManager: () => ({
      availableMCPServers: mockServers.map(({ serverName, dbId, ...config }) => ({
        serverName,
        dbId,
        config,
        effectivePermissions: 1,
      })),
      availableMCPServersMap: Object.fromEntries(
        mockServers.map((server) => [server.serverName, server]),
      ),
      getConfigDialogProps: () => null,
      getServerStatusIconProps: () => ({}),
      getOAuthUrl: () => null,
    }),
  };
});

function renderPanel(definitions = servers) {
  mockServers = definitions;
  const query = new QueryClient();
  const view = render(
    <QueryClientProvider client={query}>
      <MemoryRouter>
        <MCPBuilderPanel />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { query, ...view };
}

const privateLabel = 'Private originals';
const publicLabel = 'Public MCP servers';
const otherLabel = 'Other available MCP servers';
const catalog = jest.mocked(dataService.getMCPPublicationCatalog);

describe('MCP Builder panel', () => {
  beforeEach(() => {
    mockExpanded = true;
    mockCanUse = true;
    catalog.mockReset().mockResolvedValue(publication);
  });

  test('groups same-title versions by database ID and labels operator servers in the public list', async () => {
    const { query } = renderPanel();

    const originals = await screen.findByRole('list', { name: privateLabel });
    const published = screen.getByRole('list', { name: publicLabel });
    const other = screen.getByRole('list', { name: otherLabel });
    expect(screen.getAllByRole('list')).toEqual([originals, published, other]);
    expect(within(originals).getByText('Echo')).toBeInTheDocument();
    const copy = within(published).getByText('Echo').closest('li');
    expect(copy).not.toHaveTextContent('System configuration');
    expect(within(published).getAllByText('System configuration')).toHaveLength(2);
    expect(within(other).getByText('Agent only')).toBeInTheDocument();
    expect(query.getQueryData([QueryKeys.mcpPublicationCatalog, 'user', 'tenant'])).toEqual(
      publication,
    );
  });

  test('filters all groups by display title or server name and hides empty groups', async () => {
    renderPanel();
    await screen.findByRole('list', { name: privateLabel });
    const search = screen.getByRole('textbox', { name: 'Filter MCP servers by name' });

    fireEvent.change(search, { target: { value: 'ECHO' } });
    expect(screen.getAllByText('Echo')).toHaveLength(2);
    expect(screen.queryByRole('list', { name: otherLabel })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'echo-copy' } });
    expect(screen.getAllByRole('list')).toEqual([screen.getByRole('list', { name: publicLabel })]);

    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getByText('No MCP servers match your filter')).toBeInTheDocument();
  });

  test('keeps available cards visible while loading and after a catalog failure, then retries', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      catalog.mockRejectedValueOnce(new Error('Network failure'));
      renderPanel();

      expect(
        within(screen.getByRole('list', { name: otherLabel })).getAllByText('Echo'),
      ).toHaveLength(2);
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load');
      expect(
        within(screen.getByRole('list', { name: otherLabel })).getAllByText('Echo'),
      ).toHaveLength(2);
      expect(screen.queryByRole('list', { name: privateLabel })).not.toBeInTheDocument();
      expect(
        within(screen.getByRole('list', { name: publicLabel })).getByText('Operator'),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByRole('list', { name: privateLabel })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(catalog).toHaveBeenCalledTimes(2);
    } finally {
      error.mockRestore();
    }
  });

  test('skips the publication query for an empty list or operator-only list', () => {
    const { unmount } = renderPanel([]);
    expect(screen.getByText('No MCP servers yet')).toBeInTheDocument();

    unmount();
    renderPanel(servers.filter(({ dbId }) => dbId == null));
    expect(
      within(screen.getByRole('list', { name: publicLabel })).getAllByRole('listitem'),
    ).toHaveLength(2);
    expect(catalog).not.toHaveBeenCalled();
  });

  test.each(['hidden', 'without MCP access'])(
    'does not request publication data when %s',
    (state) => {
      mockExpanded = state !== 'hidden';
      mockCanUse = state !== 'without MCP access';
      renderPanel();
      expect(catalog).not.toHaveBeenCalled();
    },
  );
});
