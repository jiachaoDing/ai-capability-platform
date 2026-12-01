import { act, fireEvent, render, screen } from '@testing-library/react';
import { Outlet, RouterProvider, createMemoryRouter } from 'react-router-dom';
import PrimaryNav from '../PrimaryNav';

const hubTitle = 'Capability Hub';

function setup(entry: string, basename = '/') {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <>
            <PrimaryNav inert={false} />
            <Outlet />
          </>
        ),
        children: [
          { path: 'c/:conversationId?', element: null },
          { path: 'capability-hub/*', element: <h1>{hubTitle}</h1> },
        ],
      },
    ],
    { basename, initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

it('switches from an existing chat to the Hub and back via browser history', async () => {
  const router = setup('/librechat/c/123', '/librechat');
  const chat = screen.getByRole('link', { name: 'Chat' });
  const hub = screen.getByRole('link', { name: 'Capability Hub' });
  expect(chat).toHaveAttribute('aria-current', 'page');
  expect(chat).toHaveAttribute('href', '/librechat/c/123');
  expect(hub).toHaveAttribute('href', '/librechat/capability-hub');

  fireEvent.click(chat);
  expect(router.state.location.pathname).toBe('/librechat/c/123');

  fireEvent.click(hub);
  expect(await screen.findByRole('heading', { name: 'Capability Hub' })).toBeInTheDocument();
  expect(hub).toHaveAttribute('aria-current', 'page');
  expect(chat).not.toHaveAttribute('aria-current');

  await act(() => router.navigate(-1));
  expect(router.state.location.pathname).toBe('/librechat/c/123');
  expect(chat).toHaveAttribute('aria-current', 'page');
});

it('opens the existing new-chat route from a Hub deep link', () => {
  const router = setup('/capability-hub/mcp/weather');
  expect(screen.getByRole('link', { name: 'Capability Hub' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const chat = screen.getByRole('link', { name: 'Chat' });
  expect(chat).toHaveAttribute('href', '/c/new');

  fireEvent.click(chat);
  expect(router.state.location.pathname).toBe('/c/new');
  expect(chat).toHaveAttribute('aria-current', 'page');
});
