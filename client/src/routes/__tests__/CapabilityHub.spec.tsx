import { dataService, QueryKeys } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { MCPServersListResponse } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { AgentItem } from '~/components/SidePanel/Agents/Tools/items/types';
import {
  useCreateMCPServerMutation,
  useDeleteMCPServerMutation,
  useUpdateMCPServerMutation,
} from '~/data-provider/MCP/mutations';
import CapabilityHub from '../CapabilityHub';

const mockRetry = jest.fn();
const mockToggleFavorite = jest.fn();
let mockLoading = false;
let mockError = false;
let mockDesktop = true;
const config = { type: 'streamable-http', url: 'https://mcp.example.test' } as const;
const mockServers: MCPServersListResponse = {
  weather: { ...config, serverName: 'weather', title: 'Weather MCP', author: 'user', dbId: 'one' },
  calendar: { ...config, serverName: 'calendar', title: 'Calendar MCP' },
};
const mockTools = { servers: { weather: { tools: [] } } };

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      createMCPServer: jest.fn(),
      updateMCPServer: jest.fn(),
      deleteMCPServer: jest.fn(),
    },
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { id: 'user' } }),
  useGetAgentsConfig: () => ({ agentsConfig: { capabilities: ['tools', 'actions'] } }),
  useHasAccess: () => true,
  useHasMemoryAccess: () => false,
  useToolFavorites: () => ({
    favoriteKeys: new Set(['mcp:weather', 'tool:wolfram', 'builtin:handoffs']),
    toggle: mockToggleFavorite,
  }),
  activateCatalog: jest.fn(),
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user' } }),
}));

jest.mock('~/data-provider', () => ({
  useAvailableToolsQuery: () => ({
    data: mockLoading || mockError ? undefined : [{ pluginKey: 'wolfram', name: 'Wolfram' }],
    isInitialLoading: mockLoading,
    isError: mockError,
    refetch: mockRetry,
  }),
  useVerifyAgentToolAuth: () => ({}),
  useMCPToolsQuery: () => ({ data: mockTools }),
}));

jest.mock('~/hooks/MCP/useMCPServerManager', () => {
  const { useQuery } =
    jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  const { QueryKeys } = jest.requireActual('librechat-data-provider');
  return {
    useMCPServerManager: () => {
      const { data } = useQuery<MCPServersListResponse>([QueryKeys.mcpServers], { enabled: false });
      return { availableMCPServers: Object.values(data ?? {}), availableMCPServersMap: data };
    },
  };
});

jest.mock('~/hooks/MCP/useMCPRefresh', () => ({ useMCPRefresh: jest.fn() }));
jest.mock('~/hooks/useCatalogWarmup', () => ({ useCatalogReady: () => true }));
jest.mock('~/hooks/useLocalize', () => () => (key: string) => key);

jest.mock('@ariakit/react/menu', () => ({
  MenuButton: ({ render }: { render: ReactNode }) => render,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useMediaQuery: () => mockDesktop,
  TooltipAnchor: ({ render }: { render: ReactNode }) => render,
  DropdownPopup: ({ items }: { items: Array<{ label: string; onClick: () => void }> }) => (
    <div aria-label="creation options">
      {items.map(({ label, onClick }) => (
        <button type="button" key={label} onClick={onClick}>
          {label}
        </button>
      ))}
    </div>
  ),
}));

jest.mock('~/components/SidePanel/Agents/Tools/ItemDialog/ItemDialog', () => ({
  __esModule: true,
  default: ({ item, onClose }: { item: AgentItem | null; onClose: () => void }) =>
    item ? (
      <div role="dialog" aria-label={item.name}>
        <button type="button" onClick={onClose}>
          {'Close'}
        </button>
      </div>
    ) : null,
}));

jest.mock('~/components/SidePanel/Agents/Tools/ItemDialog/AddMcpServerDialog', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="Create MCP" /> : null,
}));

function hub(servers = mockServers) {
  const query = new QueryClient();
  query.setQueryData([QueryKeys.mcpServers], servers);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={query}>{children}</QueryClientProvider>
  );
  return { ...render(<CapabilityHub />, { wrapper }), wrapper };
}

describe('Capability Hub', () => {
  beforeEach(() => {
    mockLoading = false;
    mockError = false;
    mockDesktop = true;
    mockToggleFavorite.mockClear();
  });

  test.each([true, false])('only shows and counts Hub kinds (desktop: %s)', (desktop) => {
    mockDesktop = desktop;
    hub();
    expect(screen.queryByText('com_ui_tools_kind_official')).not.toBeInTheDocument();
    expect(screen.queryByText('com_ui_tools_kind_tools')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_all_proper 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const mcp = screen.getByRole('button', { name: 'com_ui_tools_kind_mcp 2' });
    const actions = screen.getByRole('button', { name: 'com_ui_tools_kind_actions' });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Weather MCP/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Calendar MCP/ })).toBeInTheDocument();
    fireEvent.click(actions);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    fireEvent.click(mcp);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  test('filters and opens details from the page without selecting an agent tool', () => {
    hub();
    const page = screen.getByRole('main');
    expect(
      within(page).getByRole('heading', { name: 'com_ui_capability_hub' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const search = within(page).getByRole('textbox', { name: 'com_ui_tools_marketplace_search' });
    for (const value of ['wolfram', 'com_ui_agent_handoffs']) {
      fireEvent.change(search, { target: { value } });
      expect(screen.getByText('com_ui_tools_search_no_results')).toBeInTheDocument();
    }
    fireEvent.change(search, { target: { value: 'weather' } });
    const card = screen.getByRole('button', { name: /Weather MCP/ });
    expect(card).not.toHaveAttribute('aria-pressed');
    fireEvent.click(card);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Weather MCP' })).getByText('Close'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(search).toHaveValue('weather');
  });

  test('keeps Favorites scoped to the Hub catalog', () => {
    hub();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tools_view_favorites' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Weather MCP/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_unfavorite' }));
    expect(mockToggleFavorite).toHaveBeenCalledWith(expect.objectContaining({ id: 'weather' }));
  });

  test('shows only authored MCPs in Made by you and updates on create, edit, and delete', async () => {
    const shared = {
      ...config,
      serverName: 'shared',
      title: 'Shared MCP',
      author: 'other-user',
      dbId: 'two',
    };
    const { wrapper } = hub({ ...mockServers, shared });
    expect(screen.getByRole('button', { name: /Shared MCP/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Calendar MCP/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tools_view_made_by_you' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Weather MCP/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Shared MCP|Calendar MCP/ }),
    ).not.toBeInTheDocument();

    const { result } = renderHook(
      () => ({
        create: useCreateMCPServerMutation(),
        update: useUpdateMCPServerMutation(),
        remove: useDeleteMCPServerMutation(),
      }),
      { wrapper },
    );
    const created = {
      ...config,
      serverName: 'new',
      title: 'New MCP',
      author: 'user',
      dbId: 'three',
    };
    jest.mocked(dataService.createMCPServer).mockResolvedValue(created);
    await act(async () => {
      await result.current.create.mutateAsync({ config: { ...config, title: created.title } });
    });
    expect(await screen.findByRole('button', { name: /New MCP/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /New MCP/ }));
    expect(screen.getByRole('dialog', { name: 'New MCP' })).toBeInTheDocument();

    const updated = { ...created, title: 'Renamed MCP' };
    jest.mocked(dataService.updateMCPServer).mockResolvedValue(updated);
    await act(async () => {
      await result.current.update.mutateAsync({
        serverName: created.serverName,
        data: { config: { ...config, title: updated.title } },
      });
    });
    expect(await screen.findByRole('button', { name: /Renamed MCP/ })).toBeInTheDocument();
    const detail = screen.getByRole('dialog', { name: 'Renamed MCP' });
    fireEvent.click(within(detail).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('button', { name: /New MCP/ })).not.toBeInTheDocument();

    jest.mocked(dataService.deleteMCPServer).mockResolvedValue({ success: true });
    await act(async () => {
      await result.current.remove.mutateAsync(created.serverName);
      await result.current.remove.mutateAsync('weather');
    });
    await waitFor(() =>
      expect(screen.getByText('com_ui_tools_view_mine_empty')).toBeInTheDocument(),
    );
  });

  test('offers MCP creation but no action tied to an Agent', () => {
    hub();
    const options = within(screen.getByLabelText('creation options'));
    expect(
      options.queryByRole('button', { name: 'com_ui_tools_kind_actions' }),
    ).not.toBeInTheDocument();
    fireEvent.click(options.getByRole('button', { name: 'com_ui_tools_kind_mcp' }));
    expect(screen.getByRole('dialog', { name: 'Create MCP' })).toBeInTheDocument();
  });

  test('reports loading and retries a failed catalog source', () => {
    mockLoading = true;
    const { rerender } = hub();
    expect(screen.getByRole('status')).toHaveTextContent('com_ui_loading');
    mockLoading = false;
    mockError = true;
    rerender(<CapabilityHub />);
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_tools_marketplace_load_error');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRetry).toHaveBeenCalledTimes(1);
  });
});
