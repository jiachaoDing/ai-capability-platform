import { dataService } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { OGDialog, OGDialogContent, OGDialogDescription, OGDialogTitle } from '@librechat/client';
import Publication from '../Publication';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getMCPPublication: jest.fn(),
      submitMCPPublication: jest.fn(),
      withdrawMCPPublication: jest.fn(),
    },
  };
});

it('shows a failed submission, then keeps the pending status until withdrawal', async () => {
  const receipt = { id: 'application', submittedAt: '2026-11-28T00:00:00.000Z' };
  const query = jest.mocked(dataService.getMCPPublication);
  const submit = jest.mocked(dataService.submitMCPPublication);
  const withdraw = jest.mocked(dataService.withdrawMCPPublication);
  query.mockResolvedValue({ pending: null });
  submit.mockRejectedValueOnce({
    isAxiosError: true,
    response: { data: { code: 'mcp_publish_sensitive_header' } },
  });
  submit.mockImplementation(async () => {
    query.mockResolvedValue({ pending: receipt });
    return { pending: receipt };
  });
  withdraw.mockImplementation(async () => {
    query.mockResolvedValue({ pending: null });
    return { pending: null };
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Publication source="server" user="owner" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'com_ui_mcp_publish' }));
  const confirm = await screen.findByRole('button', { name: 'com_ui_mcp_publish_submit' });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_mcp_publish_sensitive_header');

  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  const cancel = await screen.findByRole('button', { name: 'com_ui_mcp_publish_withdraw' });
  expect(screen.getByRole('dialog', { name: 'com_ui_mcp_publish_pending' })).toBeVisible();
  await waitFor(() => expect(cancel).toBeEnabled());
  fireEvent.click(cancel);
  await screen.findByRole('button', { name: 'com_ui_mcp_publish_submit' });
  expect(withdraw).toHaveBeenCalledWith('server', receipt.id);
});

it('shows the current application and the matching action outside the confirmation dialog', async () => {
  const query = jest.mocked(dataService.getMCPPublication);
  const withdraw = jest.mocked(dataService.withdrawMCPPublication);
  query.mockResolvedValue({
    pending: { id: 'application', submittedAt: '2026-11-28T00:00:00.000Z' },
  });
  withdraw.mockImplementation(async () => {
    query.mockResolvedValue({ pending: null });
    return { pending: null };
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OGDialog open>
        <OGDialogContent>
          <OGDialogTitle>{'MCP details'}</OGDialogTitle>
          <OGDialogDescription>{'Server information'}</OGDialogDescription>
          <Publication source="server" user="owner" showStatus />
        </OGDialogContent>
      </OGDialog>
    </QueryClientProvider>,
  );
  const action = await screen.findByRole('button', { name: 'com_ui_mcp_publish_withdraw' });
  expect(screen.getByRole('status')).toHaveTextContent('com_ui_hub_status_pending');
  expect(screen.getByText('com_ui_hub_publish_pending_help')).toBeVisible();
  fireEvent.click(action);
  const dialog = screen.getByRole('dialog', { name: 'com_ui_mcp_publish_pending' });
  const confirm = within(dialog).getByRole('button', { name: 'com_ui_mcp_publish_withdraw' });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  expect(await within(dialog).findByText('com_ui_mcp_publish_submit')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('status')).toHaveTextContent('com_ui_hub_status_draft');
  const publish = screen.getByRole('button', { name: 'com_ui_mcp_publish_submit' });
  await waitFor(() => expect(publish).toHaveFocus());
});

it('offers a new version on approved capabilities and shows rejection reasons', async () => {
  const query = jest.mocked(dataService.getMCPPublication);
  query.mockImplementation(async (source) =>
    source === 'published'
      ? { pending: null, review: { status: 'approved' }, published: { version: 2 } }
      : { pending: null, review: { status: 'rejected', reason: 'Please add a description.' } },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Publication source="published" user="owner" showStatus />
      <Publication source="rejected" user="owner" showStatus />
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'com_ui_hub_publish_resubmit' });
  const [published, rejected] = await screen.findAllByRole('status');
  expect(published).toHaveTextContent('com_ui_hub_status_published');
  expect(published).toHaveTextContent('com_ui_hub_version');
  expect(screen.getByRole('button', { name: 'com_ui_hub_publish_revision' })).toBeEnabled();
  expect(rejected).toHaveTextContent('com_ui_hub_status_rejected');
  expect(screen.getByText('com_ui_mcp_review_reason_value')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'com_ui_hub_publish_resubmit' })).toBeEnabled();
});
