import { useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Button, Textarea } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  QueryKeys,
  dataService,
  MutationKeys,
  ResourceType,
  mcpReviewStatuses,
  MCP_REVIEW_REASON_LIMIT,
} from 'librechat-data-provider';
import type { MCPReviewDecision, MCPReviewEntry, MCPReviewStatus } from 'librechat-data-provider';
import type { McpItem } from '~/components/SidePanel/Agents/Tools/items/types';
import ItemDialog from '~/components/SidePanel/Agents/Tools/ItemDialog/ItemDialog';
import ToolCard from '~/components/SidePanel/Agents/Tools/ToolCard';
import { useMCPReviews } from '~/data-provider/MCP/review';
import { useLocalize } from '~/hooks';

const labels = {
  pending: 'com_ui_mcp_review_pending',
  approved: 'com_ui_mcp_review_approved',
  rejected: 'com_ui_mcp_review_rejected',
} as const;

function errorLabel(code?: string) {
  switch (code) {
    case 'mcp_review_not_pending':
      return 'com_ui_mcp_publish_not_pending';
    case 'mcp_review_transactions_required':
      return 'com_ui_mcp_review_transactions_required';
    case 'mcp_review_invalid_snapshot':
      return 'com_ui_mcp_review_invalid_snapshot';
    default:
      return 'com_ui_mcp_review_save_error';
  }
}

function card(entry: MCPReviewEntry): McpItem {
  const name = entry.title || entry.serverName;
  return {
    kind: 'mcp',
    id: entry.id,
    name,
    description: entry.description ?? '',
    iconKey: 'mcp',
    toolCount: 0,
    server: {
      serverName: entry.serverName,
      tools: [],
      isConfigured: false,
      isConnected: false,
      metadata: { pluginKey: entry.serverName, name },
    },
  };
}

export default function Review({ user }: { user: string }) {
  const localize = useLocalize();
  const [status, setStatus] = useState<MCPReviewStatus>('pending');
  const [selected, setSelected] = useState<MCPReviewEntry | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const filter = useRef<HTMLButtonElement | null>(null);
  const query = useMCPReviews(user, status);
  const entries = query.data?.pages.flatMap((page) => page.entries) ?? [];

  return (
    <section className="space-y-4">
      <h2 className="text-text-primary text-xl font-semibold">
        {localize('com_ui_mcp_review_title')}
      </h2>
      <div
        role="group"
        aria-label={localize('com_ui_mcp_review_status')}
        className="flex flex-wrap gap-2"
      >
        {mcpReviewStatuses.map((value) => (
          <Button
            key={value}
            type="button"
            ref={status === value ? filter : undefined}
            aria-pressed={status === value}
            variant={status === value ? 'outline' : 'ghost'}
            onClick={() => setStatus(value)}
          >
            {localize(labels[value])}
          </Button>
        ))}
      </div>
      {query.isInitialLoading && <p role="status">{localize('com_ui_loading')}</p>}
      {query.isError && <Retry fetching={query.isFetching} onClick={() => void query.refetch()} />}
      {!query.isError && !query.isInitialLoading && entries.length === 0 && (
        <p role="status" className="text-text-secondary">
          {localize('com_ui_mcp_review_empty')}
        </p>
      )}
      {entries.length > 0 && (
        <ul className="space-y-3" aria-label={localize(labels[status])}>
          {entries.map((entry) => (
            <li key={entry.id}>
              <ToolCard
                item={card(entry)}
                attribution={entry.publisherName ?? entry.publisher}
                detailLabel={localize('com_ui_mcp_review_details')}
                onToggle={() => {
                  trigger.current =
                    document.activeElement instanceof HTMLButtonElement
                      ? document.activeElement
                      : filter.current;
                  setSelected(entry);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.fetchNextPage()}
        >
          {localize(query.isFetchingNextPage ? 'com_ui_loading' : 'com_ui_load_more')}
        </Button>
      )}
      <ItemDialog
        item={selected && card(selected)}
        trigger={trigger}
        onClose={() => {
          if (!trigger.current?.isConnected) {
            trigger.current = filter.current;
          }
          setSelected(null);
        }}
        renderBody={() => selected && <Details key={selected.id} user={user} entry={selected} />}
      />
    </section>
  );
}

function Retry({ fetching, onClick }: { fetching: boolean; onClick: () => void }) {
  const localize = useLocalize();
  return (
    <div className="text-text-secondary flex flex-wrap items-center gap-2">
      <p role="alert">{localize('com_ui_mcp_review_load_error')}</p>
      <Button type="button" variant="outline" size="sm" disabled={fetching} onClick={onClick}>
        {localize('com_ui_retry')}
      </Button>
    </div>
  );
}

function Details({ user, entry }: { user: string; entry: MCPReviewEntry }) {
  const localize = useLocalize();
  const client = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const key = [QueryKeys.mcpReview, user, entry.id];
  const query = useQuery(key, () => dataService.getMCPReview(entry.id), { retry: false });
  const review = useMutation(
    (decision: MCPReviewDecision) => dataService.reviewMCPPublication(entry.id, decision),
    {
      mutationKey: [MutationKeys.reviewMCPPublication, entry.id],
      onSuccess: (_data, decision) => {
        void client.invalidateQueries([QueryKeys.mcpPublication]);
        void client.invalidateQueries([QueryKeys.mcpPublicationCatalog]);
        if (decision.status === 'approved') {
          void client.invalidateQueries([QueryKeys.mcpServers]);
          void client.invalidateQueries([QueryKeys.mcpTools]);
          void client.invalidateQueries([QueryKeys.mcpConnectionStatus]);
          void client.invalidateQueries([
            QueryKeys.effectivePermissions,
            'all',
            ResourceType.MCPSERVER,
          ]);
        }
      },
      onSettled: () => {
        void client.invalidateQueries(key);
        void client.invalidateQueries([QueryKeys.mcpReviews, user]);
      },
    },
  );
  if (query.isInitialLoading) {
    return <p role="status">{localize('com_ui_loading')}</p>;
  }
  const record = query.data;
  if (!record) {
    return <Retry fetching={query.isFetching} onClick={() => void query.refetch()} />;
  }
  const decision = review.isSuccess ? review.variables : undefined;
  const status = decision?.status ?? record.status;
  const rejection = decision?.status === 'rejected' ? decision.reason : record.reason;
  const code = isAxiosError<{ code?: string }>(review.error)
    ? review.error.response?.data?.code
    : undefined;

  return (
    <div className="space-y-4 text-sm">
      <div className="text-text-secondary space-y-1">
        <p role="status" className="text-text-primary font-medium">
          {localize(labels[status])}
        </p>
        <p>
          {localize('com_ui_mcp_review_publisher', {
            name: record.publisherName ?? record.publisher,
          })}
        </p>
        <p>{localize('com_ui_mcp_review_source', { name: record.serverName })}</p>
        <p>
          {localize('com_ui_mcp_publish_submitted', {
            0: new Date(record.submittedAt).toLocaleString(),
          })}
        </p>
        {record.reviewer && record.reviewedAt && (
          <p>
            {localize('com_ui_mcp_review_audit', {
              reviewer: record.reviewer,
              date: new Date(record.reviewedAt).toLocaleString(),
            })}
          </p>
        )}
        {record.platform && (
          <p>{localize('com_ui_mcp_review_platform', { name: record.platform.serverName })}</p>
        )}
        {rejection && (
          <p className="break-words whitespace-pre-wrap">
            {localize('com_ui_mcp_review_reason_value', { reason: rejection })}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="text-text-primary font-semibold">
          {localize('com_ui_mcp_review_snapshot')}
        </h3>
        <pre className="bg-surface-tertiary text-text-primary rounded-lg p-3 text-xs break-all whitespace-pre-wrap">
          {JSON.stringify(record.config, null, 2)}
        </pre>
      </div>
      {review.isError && (
        <p role="alert" className="text-text-secondary">
          {localize(errorLabel(code))}
        </p>
      )}
      {status === 'pending' &&
        (rejecting ? (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!review.isLoading) {
                review.mutate({ status: 'rejected', reason: reason.trim() || undefined });
              }
            }}
          >
            <label className="text-text-primary block space-y-2">
              <span>{localize('com_ui_mcp_review_reason')}</span>
              <Textarea
                value={reason}
                maxLength={MCP_REVIEW_REASON_LIMIT}
                disabled={review.isLoading}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={review.isLoading}
                onClick={() => setRejecting(false)}
              >
                {localize('com_ui_cancel')}
              </Button>
              <Button type="submit" variant="destructive" disabled={review.isLoading}>
                {localize('com_ui_reject')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={review.isLoading}
              onClick={() => setRejecting(true)}
            >
              {localize('com_ui_reject')}
            </Button>
            <Button
              type="button"
              disabled={review.isLoading}
              onClick={() => review.mutate({ status: 'approved' })}
            >
              {localize('com_ui_approve')}
            </Button>
          </div>
        ))}
      {review.isLoading && <p role="status">{localize('com_ui_loading')}</p>}
    </div>
  );
}
