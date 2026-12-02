import React from 'react';
import userEvent from '@testing-library/user-event';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Constants } from 'librechat-data-provider';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMarketplaceHost } from '~/components/Agents/MarketplaceContext';
import AgentHost from '~/components/CapabilityHub/AgentHost';
import MarketplaceRoute from '../Marketplace';

const mockClearAllConversations = jest.fn();
const mockClearMessagesCache = jest.fn();

jest.mock('@librechat/chat/react', () => ({
  ...jest.requireActual('@librechat/chat/react'),
  ChatProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('~/utils/messages', () => ({
  clearMessagesCache: (...args: unknown[]) => mockClearMessagesCache(...args),
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: { useClearConvoState: () => mockClearAllConversations },
}));

const START_LABEL = 'start';

function Start() {
  const { resetNewConversation } = useMarketplaceHost();
  return <button type="button" aria-label="start" onClick={resetNewConversation} />;
}

describe('MarketplaceRoute', () => {
  beforeEach(() => jest.clearAllMocks());

  it('resets the open conversations and the new-chat transcript for the marketplace', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AgentHost>
          <Start />
        </AgentHost>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole('button', { name: START_LABEL }));

    /* `true` clears every parallel conversation a multi-conversation session left open,
       not just the active one, so an agent started from a card is a new conversation
       rather than another column beside them. */
    expect(mockClearAllConversations).toHaveBeenCalledWith(true);
    expect(mockClearMessagesCache).toHaveBeenCalledWith(expect.anything(), Constants.NEW_CONVO);
  });

  it.each([
    ['/agents?mine=1', '?kind=agent&mine=1'],
    [
      '/agents/Research%20Tools?q=weather&sort=popular&mine=1&theme=example#saved',
      '?kind=agent&category=Research+Tools&q=weather&sort=popular&mine=1&theme=example',
    ],
  ])('restores %s in Capability Hub under a deployment base path', async (legacy, search) => {
    const router = createMemoryRouter(
      [
        { path: '/c/new', element: <p>{'Chat'}</p> },
        { path: '/agents/:category?', element: <MarketplaceRoute /> },
        { path: '/capability-hub', element: <p>{'Capability Hub'}</p> },
      ],
      { basename: '/librechat', initialEntries: ['/librechat/c/new', `/librechat${legacy}`] },
    );
    render(<RouterProvider router={router} />);
    expect(await screen.findByText('Capability Hub')).toBeVisible();
    expect(router.state.location).toMatchObject({
      pathname: '/librechat/capability-hub',
      search,
      hash: legacy.endsWith('#saved') ? '#saved' : '',
    });
    await act(() => router.navigate(-1));
    expect(screen.getByText('Chat')).toBeVisible();
    await act(() => router.navigate(1));
    expect(screen.getByText('Capability Hub')).toBeVisible();
  });
});
