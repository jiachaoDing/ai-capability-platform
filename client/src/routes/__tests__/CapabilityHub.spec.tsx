import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService, QueryKeys, SystemRoles } from 'librechat-data-provider';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type {
  MCPPublicationCatalog,
  MCPReviewDetail,
  MCPServersListResponse,
} from 'librechat-data-provider';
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
let mockRole: SystemRoles = SystemRoles.USER;
const config = { type: 'streamable-http', url: 'https://mcp.example.test' } as const;
const mockServers: MCPServersListResponse = {
  weather: { ...config, serverName: 'weather', title: 'Weather MCP', author: 'user', dbId: 'copy' },
  original: {
    ...config,
    serverName: 'original',
    title: 'Original MCP',
    author: 'user',
    dbId: 'one',
  },
  calendar: { ...config, serverName: 'calendar', title: 'Calendar MCP' },
};
const publications: MCPPublicationCatalog = { listed: ['copy'], originals: { one: 'approved' } };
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
      getMCPPublicationCatalog: jest.fn(),
      getMCPPublication: jest.fn(async () => ({ pending: null })),
      getMCPTools: jest.fn(),
      listMCPReviews: jest.fn(),
      getMCPReview: jest.fn(),
      reviewMCPPublication: jest.fn(),
    },
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { id: 'user', role: mockRole } }),
  useGetAgentsConfig: () => ({ agentsConfig: { capabilities: ['tools', 'actions'] } }),
  useHasAccess: () => true,
  useHasMemoryAccess: () => false,
  useToolFavorites: () => ({
    isFavorite: (item: AgentItem) => item.id === 'weather',
    favoriteKeys: new Set([
      'mcp:weather',
      'mcp:original',
      'mcp:operator-yaml',
      'tool:wolfram',
      'builtin:handoffs',
    ]),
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
jest.mock('~/components/MCP/Connect', () => () => null);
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
  default: ({
    item,
    onClose,
    renderBody,
  }: {
    item: AgentItem | null;
    onClose: () => void;
    renderBody?: () => ReactNode;
  }) =>
    item ? (
      <div role="dialog" aria-label={item.name}>
        {renderBody?.()}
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

function hub(servers = mockServers, catalog = publications, path = '/capability-hub') {
  const query = new QueryClient();
  query.setQueryData([QueryKeys.mcpServers], servers);
  query.setQueryData([QueryKeys.mcpPublicationCatalog, 'user', undefined], catalog);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={query}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return { ...render(<CapabilityHub />, { wrapper }), wrapper };
}

describe('Capability Hub', () => {
  beforeEach(() => {
    mockLoading = false;
    mockError = false;
    mockDesktop = true;
    mockRole = SystemRoles.USER;
    mockToggleFavorite.mockClear();
    jest.mocked(dataService.getMCPPublicationCatalog).mockResolvedValue(publications);
  });

  test('does not show or fetch review data for a regular user', () => {
    jest.mocked(dataService.listMCPReviews).mockClear();
    hub();
    expect(screen.queryByRole('button', { name: /com_ui_mcp_review/ })).not.toBeInTheDocument();
    expect(dataService.listMCPReviews).not.toHaveBeenCalled();
  });

  test.each([true, false])(
    'opens the submitted snapshot and approves it (desktop: %s)',
    async (desktop) => {
      mockDesktop = desktop;
      mockRole = SystemRoles.ADMIN;
      const record: MCPReviewDetail = {
        id: 'application',
        serverName: 'weather',
        title: 'Submitted Weather',
        publisher: 'publisher',
        publisherName: 'Publisher A',
        status: 'pending',
        submittedAt: '2026-01-01T12:00:00.000Z',
        config: { ...config, url: 'https://snapshot.example.test/mcp' },
      };
      jest.mocked(dataService.listMCPReviews).mockImplementation(async (status) => ({
        entries: status === record.status ? [record] : [],
        pendingCount: record.status === 'pending' ? 1 : 0,
        after: null,
      }));
      jest.mocked(dataService.getMCPReview).mockImplementation(async () => ({ ...record }));
      jest.mocked(dataService.reviewMCPPublication).mockImplementation(async (_id, decision) => {
        record.status = decision.status;
      });
      hub();
      fireEvent.click(await screen.findByRole('button', { name: 'com_ui_mcp_review 1' }));
      expect(screen.getByRole('heading', { name: 'com_ui_mcp_review_title' })).toBeInTheDocument();
      fireEvent.click(
        await screen.findByRole('button', { name: /Submitted Weather.*Publisher A/ }),
      );
      const dialog = within(screen.getByRole('dialog', { name: 'Submitted Weather' }));
      expect(await dialog.findByText(/snapshot\.example\.test/)).toBeInTheDocument();
      expect(dialog.queryByText(/mcp\.example\.test/)).not.toBeInTheDocument();
      expect(dialog.getByText('com_ui_mcp_review_new')).toBeVisible();
      expect(dialog.getByText('com_ui_hub_access_none')).toBeVisible();
      expect(dialog.queryByText(/"url"/)).not.toBeInTheDocument();
      fireEvent.click(dialog.getByRole('button', { name: 'com_ui_mcp_review_raw' }));
      expect(dialog.getByText(/"url"/)).toBeVisible();
      fireEvent.click(dialog.getByRole('button', { name: 'com_ui_approve' }));
      await waitFor(() =>
        expect(dataService.reviewMCPPublication).toHaveBeenCalledWith('application', {
          status: 'approved',
        }),
      );
      await waitFor(() =>
        expect(dialog.getByRole('status')).toHaveTextContent('com_ui_mcp_review_approved'),
      );
      fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_mcp_review_approved' }));
      expect(await screen.findByRole('button', { name: /Submitted Weather/ })).toBeInTheDocument();
    },
  );

  test('can retry a failed rejection with the entered reason', async () => {
    mockRole = SystemRoles.ADMIN;
    const record: MCPReviewDetail = {
      id: 'application',
      serverName: 'weather',
      publisher: 'publisher',
      status: 'pending',
      submittedAt: '2026-01-01T12:00:00.000Z',
      config,
    };
    jest.mocked(dataService.listMCPReviews).mockImplementation(async (status) => ({
      entries: status === record.status ? [record] : [],
      pendingCount: record.status === 'pending' ? 1 : 0,
      after: null,
    }));
    jest.mocked(dataService.getMCPReview).mockImplementation(async () => ({ ...record }));
    jest
      .mocked(dataService.reviewMCPPublication)
      .mockRejectedValueOnce(new Error('network failure'))
      .mockImplementation(async (_id, decision) => {
        if (decision.status === 'rejected') {
          record.status = decision.status;
          record.reason = decision.reason;
        }
      });
    hub();
    fireEvent.click(await screen.findByRole('button', { name: 'com_ui_mcp_review 1' }));
    fireEvent.click(
      await screen.findByRole('button', { name: /weather.*com_ui_mcp_review_details/ }),
    );
    const dialog = within(screen.getByRole('dialog', { name: 'weather' }));
    fireEvent.click(await dialog.findByRole('button', { name: 'com_ui_reject' }));
    const reason = dialog.getByRole('textbox', { name: 'com_ui_mcp_review_reason' });
    fireEvent.change(reason, { target: { value: 'Please add a description.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'com_ui_reject' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('com_ui_mcp_review_save_error');
    expect(reason).toHaveValue('Please add a description.');
    fireEvent.click(dialog.getByRole('button', { name: 'com_ui_reject' }));
    await waitFor(() =>
      expect(dataService.reviewMCPPublication).toHaveBeenLastCalledWith('application', {
        status: 'rejected',
        reason: 'Please add a description.',
      }),
    );
    await waitFor(() =>
      expect(dialog.getByRole('status')).toHaveTextContent('com_ui_mcp_review_rejected'),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_mcp_review_rejected' }));
    expect(
      await screen.findByRole('button', { name: /weather.*com_ui_mcp_review_details/ }),
    ).toBeInTheDocument();
  });

  test.each([true, false])('only shows and counts listed copies (desktop: %s)', (desktop) => {
    mockDesktop = desktop;
    hub();
    expect(screen.queryByText('com_ui_tools_kind_official')).not.toBeInTheDocument();
    expect(screen.queryByText('com_ui_tools_kind_tools')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_all_proper 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const mcp = screen.getByRole('button', { name: 'com_ui_tools_kind_mcp 1' });
    const actions = screen.getByRole('button', { name: 'com_ui_tools_kind_actions' });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Weather MCP/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Calendar MCP|Original MCP/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(actions);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    fireEvent.click(mcp);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  test('filters and opens details from the page without selecting an agent tool', () => {
    hub();
    const page = screen.getByRole('main');
    expect(
      within(page).getByRole('heading', { name: 'com_ui_capability_hub' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const search = within(page).getByRole('textbox', { name: 'com_ui_tools_marketplace_search' });
    for (const value of ['wolfram', 'com_ui_agent_handoffs', 'original', 'calendar']) {
      fireEvent.change(search, { target: { value } });
      expect(screen.getByText('com_ui_tools_search_no_results')).toBeInTheDocument();
    }
    fireEvent.change(search, { target: { value: 'weather' } });
    const card = screen.getByRole('link', { name: /Weather MCP/ });
    expect(card).not.toHaveAttribute('aria-pressed');
    fireEvent.click(card);
    expect(screen.getByRole('heading', { level: 1, name: 'Weather MCP' })).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'com_ui_capability_hub' }));
    expect(search).toBeVisible();
    expect(search).toHaveValue('weather');
  });

  test('includes operator-managed MCPs in market counts, search, and favorites', () => {
    hub({
      ...mockServers,
      'operator-yaml': {
        ...config,
        serverName: 'operator-yaml',
        source: 'yaml',
        title: 'YAML MCP',
      },
      'operator-config': {
        ...config,
        serverName: 'operator-config',
        source: 'config',
        title: 'Config MCP',
      },
      'agent-only': {
        ...config,
        serverName: 'agent-only',
        source: 'config',
        title: 'Agent-only MCP',
        consumeOnly: true,
      },
    });
    expect(screen.getByRole('button', { name: 'com_ui_all_proper 3' })).toBeInTheDocument();
    const mcp = screen.getByRole('button', { name: 'com_ui_tools_kind_mcp 3' });
    expect(screen.getByRole('link', { name: /YAML MCP/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Config MCP/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Agent-only MCP|Calendar MCP|Original MCP/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(mcp);
    const search = screen.getByRole('textbox', { name: 'com_ui_tools_marketplace_search' });
    fireEvent.change(search, { target: { value: 'operator-config' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Config MCP/ })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tools_view_favorites' }));
    expect(screen.getByRole('link', { name: /YAML MCP/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Original MCP/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tools_view_made_by_you' }));
    expect(screen.getByRole('link', { name: /Original MCP/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /YAML MCP|Config MCP/ })).not.toBeInTheDocument();
  });

  test('keeps Favorites scoped to the Hub catalog', () => {
    hub();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tools_view_favorites' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Weather MCP/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Original MCP/ })).not.toBeInTheDocument();
    expect(mockToggleFavorite).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /com_ui_unfavorite.*Weather MCP/ }));
    expect(
      screen.queryByRole('heading', { level: 1, name: 'Weather MCP' }),
    ).not.toBeInTheDocument();
    expect(mockToggleFavorite).toHaveBeenCalledWith(expect.objectContaining({ id: 'weather' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tools_view_made_by_you' }));
    expect(screen.getByRole('link', { name: /Original MCP/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /com_ui_unfavorite.*Original MCP/ }),
    ).toBeInTheDocument();
  });

  test('shows only authored MCPs in Made by you and updates on create, edit, and delete', async () => {
    const shared = {
      ...config,
      serverName: 'shared',
      title: 'Shared MCP',
      author: 'other-user',
      dbId: 'two',
    };
    const catalog: MCPPublicationCatalog = {
      ...publications,
      originals: { ...publications.originals },
    };
    jest.mocked(dataService.getMCPPublicationCatalog).mockImplementation(async () => ({
      ...catalog,
      originals: { ...catalog.originals },
    }));
    const { wrapper } = hub({ ...mockServers, shared }, catalog);
    expect(
      screen.queryByRole('link', { name: /Shared MCP|Original MCP|Calendar MCP/ }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tools_view_made_by_you' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Original MCP/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Shared MCP|Calendar MCP|Weather MCP/ }),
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
    jest.mocked(dataService.createMCPServer).mockImplementation(async () => {
      catalog.originals[created.dbId] = 'unpublished';
      return created;
    });
    await act(async () => {
      await result.current.create.mutateAsync({ config: { ...config, title: created.title } });
    });
    expect(await screen.findByRole('link', { name: /New MCP/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /New MCP/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'New MCP' })).toBeInTheDocument();

    const updated = { ...created, title: 'Renamed MCP' };
    jest.mocked(dataService.updateMCPServer).mockResolvedValue(updated);
    await act(async () => {
      await result.current.update.mutateAsync({
        serverName: created.serverName,
        data: { config: { ...config, title: updated.title } },
      });
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Renamed MCP' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'com_ui_capability_hub' }));
    expect(screen.queryByRole('link', { name: /New MCP/ })).not.toBeInTheDocument();

    jest.mocked(dataService.deleteMCPServer).mockResolvedValue({ success: true });
    await act(async () => {
      await result.current.remove.mutateAsync(created.serverName);
      await result.current.remove.mutateAsync('original');
    });
    await waitFor(() =>
      expect(screen.getByText('com_ui_tools_view_mine_empty')).toBeInTheDocument(),
    );
  });

  test('labels the publication state of capabilities the viewer made', () => {
    const servers: MCPServersListResponse = {
      ...mockServers,
      pending: { ...config, serverName: 'pending', dbId: 'pending', title: 'Pending MCP' },
      rejected: { ...config, serverName: 'rejected', dbId: 'rejected', title: 'Rejected MCP' },
      offline: {
        ...config,
        serverName: 'offline',
        dbId: 'offline',
        title: 'Off-market copy',
        author: 'user',
      },
    };
    const catalog: MCPPublicationCatalog = {
      ...publications,
      originals: { ...publications.originals, pending: 'pending', rejected: 'rejected' },
    };
    jest.mocked(dataService.getMCPPublicationCatalog).mockResolvedValue(catalog);
    hub(servers, catalog);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText(/com_ui_hub_status_/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tools_view_made_by_you' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    const card = (name: RegExp) => screen.getByRole('link', { name }).closest('article')!;
    expect(within(card(/Pending MCP/)).getByText('com_ui_hub_status_pending')).toBeVisible();
    expect(within(card(/Rejected MCP/)).getByText('com_ui_hub_status_rejected')).toBeVisible();
    expect(within(card(/Original MCP/)).getByText('com_ui_hub_status_published')).toBeVisible();
    expect(
      screen.queryByRole('link', { name: /Weather MCP|Off-market copy/ }),
    ).not.toBeInTheDocument();
  });

  test('opens a direct link, renders the approved listing and loads tool schemas on activation', async () => {
    const getTools = jest.mocked(dataService.getMCPTools);
    getTools.mockClear().mockResolvedValue({
      servers: {
        weather: {
          name: 'weather',
          icon: '',
          authenticated: true,
          authConfig: [],
          tools: [
            {
              name: 'forecast',
              pluginKey: 'forecast',
              description: 'Weather by city',
              inputSchema: { properties: { city: { type: 'string' } } },
              outputSchema: { properties: { temperature: { type: 'number' } } },
            },
          ],
        },
      },
    });
    const catalog: MCPPublicationCatalog = {
      ...publications,
      entries: {
        copy: {
          listing: {
            overview: '**Detailed weather**\n\n<script>hidden</script>',
            examples: ['Forecast Paris'],
            integration: {
              url: 'https://provider.example.com/mcp',
              transport: 'streamable-http',
              authentication: 'Use your provider key',
            },
          },
        },
      },
    };
    jest.mocked(dataService.getMCPPublicationCatalog).mockResolvedValue(catalog);
    hub(mockServers, catalog, '/capability-hub/mcp/weather');
    expect(screen.getByText('Detailed weather').tagName).toBe('STRONG');
    expect(screen.queryByText('hidden')).not.toBeInTheDocument();
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText('Forecast Paris')).toBeVisible();
    expect(getTools).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('tab', { name: 'com_ui_hub_integration' }));
    expect(screen.getByText('https://provider.example.com/mcp')).toBeVisible();
    expect(screen.getByText('Use your provider key')).toBeVisible();
    expect(screen.queryByText('https://mcp.example.test')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'com_ui_tools' }));
    const tool = await screen.findByRole('button', { name: /forecast/ });
    expect(getTools).toHaveBeenCalledWith('weather');
    expect(screen.queryByText('city')).not.toBeInTheDocument();
    await userEvent.click(tool);
    expect(screen.getByText('city')).toBeVisible();
    expect(screen.getByText('temperature')).toBeVisible();
    expect(screen.getAllByText('string')[0]).toBeVisible();
  });

  test('offers MCP creation but no action tied to an Agent', () => {
    hub();
    expect(screen.queryByLabelText('creation options')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'com_ui_tools_new_action' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_hub_new_mcp' }));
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
