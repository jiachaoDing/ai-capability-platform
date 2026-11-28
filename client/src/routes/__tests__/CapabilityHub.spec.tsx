import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AgentItem } from '~/components/SidePanel/Agents/Tools/items/types';
import CapabilityHub from '../CapabilityHub';

const mockRetry = jest.fn();
const mockToggleFavorite = jest.fn();
let mockLoading = false;
let mockError = false;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { id: 'user' } }),
  useGetAgentsConfig: () => ({ agentsConfig: { capabilities: ['tools', 'actions'] } }),
  useHasAccess: () => true,
  useHasMemoryAccess: () => false,
  useToolFavorites: () => ({ favoriteKeys: new Set(['tool:wolfram']), toggle: mockToggleFavorite }),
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
}));

jest.mock('~/hooks/MCP/useMcpCatalog', () => ({
  useMcpCatalog: () => ({ mcpServersMap: new Map(), mcpToolsLoading: false }),
}));

jest.mock('@ariakit/react/menu', () => ({
  MenuButton: ({ render }: { render: ReactNode }) => render,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useMediaQuery: () => true,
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

describe('Capability Hub Tool Library', () => {
  beforeEach(() => {
    mockLoading = false;
    mockError = false;
  });

  test('filters and opens details from the page without selecting an agent tool', () => {
    render(<CapabilityHub />);
    const page = screen.getByRole('main');
    expect(
      within(page).getByRole('heading', { name: 'com_ui_capability_hub' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const search = within(page).getByRole('textbox', { name: 'com_ui_tools_marketplace_search' });
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.getByText('com_ui_tools_search_no_results')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'wolfram' } });
    const card = screen.getByRole('button', { name: /Wolfram/ });
    expect(card).not.toHaveAttribute('aria-pressed');
    fireEvent.click(card);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Wolfram' })).getByText('Close'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(search).toHaveValue('wolfram');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_unfavorite' }));
    expect(mockToggleFavorite).toHaveBeenCalledWith(expect.objectContaining({ id: 'wolfram' }));
  });

  test('offers MCP creation but no action tied to an Agent', () => {
    render(<CapabilityHub />);
    const options = within(screen.getByLabelText('creation options'));
    expect(
      options.queryByRole('button', { name: 'com_ui_tools_kind_actions' }),
    ).not.toBeInTheDocument();
    fireEvent.click(options.getByRole('button', { name: 'com_ui_tools_kind_mcp' }));
    expect(screen.getByRole('dialog', { name: 'Create MCP' })).toBeInTheDocument();
  });

  test('reports loading and retries a failed catalog source', () => {
    mockLoading = true;
    const { rerender } = render(<CapabilityHub />);
    expect(screen.getByRole('status')).toHaveTextContent('com_ui_loading');
    mockLoading = false;
    mockError = true;
    rerender(<CapabilityHub />);
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_tools_marketplace_load_error');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRetry).toHaveBeenCalledTimes(1);
  });
});
