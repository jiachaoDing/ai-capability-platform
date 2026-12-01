import { useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { ChevronRight, ClipboardCheck } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Spinner,
  Skeleton,
  Textarea,
  OGDialog,
  EmptyState,
  Collapsible,
  OGDialogTitle,
  OGDialogContent,
  CollapsibleContent,
  CollapsibleTrigger,
  OGDialogDescription,
  disclosureChevronVariants,
} from '@librechat/client';
import {
  QueryKeys,
  dataService,
  MutationKeys,
  ResourceType,
  mcpReviewStatuses,
  MCP_REVIEW_REASON_LIMIT,
} from 'librechat-data-provider';
import type {
  MCPOptions,
  MCPReviewEntry,
  MCPReviewStatus,
  MCPReviewDetail,
  MCPReviewDecision,
} from 'librechat-data-provider';
import type { McpItem } from '~/components/SidePanel/Agents/Tools/items/types';
import type { TranslationKeys } from '~/hooks/useLocalize';
import type { ReactNode } from 'react';
import { access, date, transport } from '~/components/CapabilityHub/status';
import { ItemIconView } from '~/components/SidePanel/Agents/Tools/ToolCard';
import { tabList, tabTrigger } from '~/components/CapabilityHub/tabs';
import { useMCPReviews } from '~/data-provider/MCP/review';
import Copy from '~/components/CapabilityHub/Copy';
import Pill from '~/components/CapabilityHub/Pill';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const labels = {
  pending: 'com_ui_mcp_review_pending',
  approved: 'com_ui_mcp_review_approved',
  rejected: 'com_ui_mcp_review_rejected',
} as const;

const tones = { pending: 'info', approved: 'success', rejected: 'warning' } as const;

const empty: Record<MCPReviewStatus, TranslationKeys> = {
  pending: 'com_ui_mcp_review_empty_pending',
  approved: 'com_ui_mcp_review_empty_approved',
  rejected: 'com_ui_mcp_review_empty_rejected',
};

function errorLabel(code?: string) {
  switch (code) {
    case 'mcp_review_not_pending':
      return 'com_ui_mcp_publish_not_pending';
    case 'mcp_review_transactions_required':
      return 'com_ui_mcp_review_transactions_required';
    case 'mcp_review_invalid_snapshot':
      return 'com_ui_mcp_review_invalid_snapshot';
    case 'mcp_review_platform_missing':
      return 'com_ui_hub_review_platform_missing';
    default:
      return 'com_ui_mcp_review_save_error';
  }
}

function card(entry: MCPReviewEntry, icon?: string): McpItem {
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
      metadata: { pluginKey: entry.serverName, name, icon },
    },
  };
}

export default function Review({ user }: { user: string }) {
  const localize = useLocalize();
  const [status, setStatus] = useState<MCPReviewStatus>('pending');
  const [selected, setSelected] = useState<MCPReviewEntry | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const query = useMCPReviews(user, status);
  const count = query.data?.pages[0]?.pendingCount;
  const entries = query.data?.pages.flatMap((page) => page.entries) ?? [];

  return (
    <section className="mx-auto w-full max-w-4xl space-y-5 px-1 py-1 md:px-2">
      <header className="space-y-1">
        <h2 className="text-text-primary text-xl font-semibold">
          {localize('com_ui_mcp_review_title')}
        </h2>
        <p className="text-text-secondary text-sm">{localize('com_ui_mcp_review_subtitle')}</p>
      </header>
      <div role="group" aria-label={localize('com_ui_mcp_review_status')} className={tabList}>
        {mcpReviewStatuses.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            className={cn(tabTrigger, 'inline-flex items-center gap-1.5')}
            onClick={() => setStatus(value)}
          >
            {localize(labels[value])}
            {value === 'pending' && count != null && count > 0 && (
              <span className="bg-surface-tertiary text-text-primary rounded-full px-1.5 text-xs tabular-nums">
                {count}
              </span>
            )}
          </button>
        ))}
      </div>
      {query.isInitialLoading && (
        <div role="status" aria-label={localize('com_ui_loading')} className="space-y-2">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-[4.5rem] w-full rounded-xl" />
          ))}
        </div>
      )}
      {query.isError && <Retry fetching={query.isFetching} onClick={() => void query.refetch()} />}
      {!query.isError && !query.isInitialLoading && entries.length === 0 && (
        <div role="status">
          <EmptyState icon={ClipboardCheck} description={localize(empty[status])} />
        </div>
      )}
      {entries.length > 0 && (
        <ul className="space-y-2" aria-label={localize(labels[status])}>
          {entries.map((entry) => {
            const name = entry.title || entry.serverName;
            const by = entry.publisherName ?? localize('com_ui_hub_publisher');
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={`${name} · ${by} · ${localize('com_ui_mcp_review_details')}`}
                  className="border-border-light bg-surface-primary hover:border-border-medium focus-visible:ring-ring-primary flex w-full items-center gap-4 rounded-xl border px-4 py-3 text-start transition-colors hover:shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                  onClick={(event) => {
                    trigger.current = event.currentTarget;
                    setSelected(entry);
                  }}
                >
                  <ItemIconView item={card(entry)} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="text-text-primary block truncate text-sm font-semibold">
                      {name}
                    </span>
                    <span className="text-text-secondary block truncate text-xs">
                      {by} · {date(entry.submittedAt)}
                    </span>
                  </span>
                  {entry.version != null && (
                    <span className="text-text-secondary hidden text-xs sm:inline">
                      {localize('com_ui_hub_version', { version: entry.version })}
                    </span>
                  )}
                  <ChevronRight
                    className="text-text-tertiary size-4 shrink-0 rtl:rotate-180"
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {query.hasNextPage && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}
          >
            {localize(query.isFetchingNextPage ? 'com_ui_loading' : 'com_ui_load_more')}
          </Button>
        </div>
      )}
      <OGDialog open={selected != null} onOpenChange={(open) => !open && setSelected(null)}>
        <OGDialogContent
          className="flex max-h-[90dvh] w-11/12 max-w-3xl flex-col gap-0 overflow-hidden p-0"
          onCloseAutoFocus={(event) => {
            if (trigger.current?.isConnected) {
              event.preventDefault();
              trigger.current.focus();
            }
          }}
        >
          {selected && <Details key={selected.id} user={user} entry={selected} />}
        </OGDialogContent>
      </OGDialog>
    </section>
  );
}

function Retry({ fetching, onClick }: { fetching: boolean; onClick: () => void }) {
  const localize = useLocalize();
  return (
    <Alert variant="error">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>{localize('com_ui_mcp_review_load_error')}</p>
        <Button type="button" variant="outline" size="sm" disabled={fetching} onClick={onClick}>
          {localize('com_ui_retry')}
        </Button>
      </div>
    </Alert>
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
        setRejecting(false);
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
  const name = entry.title || entry.serverName;
  const record = query.data;
  const decision = review.isSuccess ? review.variables : undefined;
  const status = decision?.status ?? record?.status ?? entry.status;
  const code = isAxiosError<{ code?: string }>(review.error)
    ? review.error.response?.data?.code
    : undefined;

  return (
    <>
      <div className="border-border-light flex items-start gap-4 border-b px-6 pt-6 pb-5">
        <ItemIconView item={card(entry, record?.config.iconPath)} size="lg" />
        <div className="min-w-0 flex-1 space-y-1.5 pe-6">
          <OGDialogTitle className="text-text-primary text-lg font-semibold break-words">
            {name}
          </OGDialogTitle>
          <OGDialogDescription className="text-text-secondary text-sm">
            {localize('com_ui_mcp_review_byline', {
              name: entry.publisherName ?? localize('com_ui_hub_publisher'),
              date: date(entry.submittedAt),
            })}
          </OGDialogDescription>
          <div className="flex flex-wrap gap-2 pt-1">
            <Pill tone={tones[status]} role="status">
              {localize(labels[status])}
            </Pill>
            {record && status === 'pending' && (
              <Pill tone="neutral">
                {record.replaces
                  ? localize('com_ui_mcp_review_update', { version: record.replaces })
                  : localize('com_ui_mcp_review_new')}
              </Pill>
            )}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-6 py-5">
        {query.isInitialLoading && (
          <div role="status" aria-label={localize('com_ui_loading')} className="space-y-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
        )}
        {!query.isInitialLoading && !record && (
          <Retry fetching={query.isFetching} onClick={() => void query.refetch()} />
        )}
        {record && (
          <>
            <Outcome record={record} decision={decision} />
            <Listing config={record.config} />
            <Connection config={record.config} />
            <Raw record={record} />
          </>
        )}
        {rejecting && (
          <div className="space-y-2">
            <label className="block space-y-2">
              <span className="text-text-primary text-sm font-medium">
                {localize('com_ui_mcp_review_reason')}
              </span>
              <Textarea
                autoFocus
                value={reason}
                rows={3}
                maxLength={MCP_REVIEW_REASON_LIMIT}
                disabled={review.isLoading}
                aria-describedby={`reject-${entry.id}-help`}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <p id={`reject-${entry.id}-help`} className="text-text-secondary text-xs">
              {localize('com_ui_mcp_review_reason_help')}
            </p>
          </div>
        )}
      </div>

      {(status === 'pending' || review.isError) && (
        <div className="border-border-light bg-surface-primary flex flex-wrap items-center justify-end gap-2 border-t px-6 py-4">
          {review.isError && (
            <p role="alert" className="text-text-destructive me-auto text-sm">
              {localize(errorLabel(code))}
            </p>
          )}
          {status === 'pending' &&
            (rejecting ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={review.isLoading}
                  onClick={() => setRejecting(false)}
                >
                  {localize('com_ui_cancel')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={review.isLoading}
                  onClick={() =>
                    review.mutate({ status: 'rejected', reason: reason.trim() || undefined })
                  }
                >
                  {review.isLoading && <Spinner className="size-4" aria-hidden="true" />}
                  {localize('com_ui_reject')}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={review.isLoading || !record}
                  onClick={() => setRejecting(true)}
                >
                  {localize('com_ui_reject')}
                </Button>
                <Button
                  type="button"
                  disabled={review.isLoading || !record}
                  onClick={() => review.mutate({ status: 'approved' })}
                >
                  {review.isLoading && <Spinner className="size-4" aria-hidden="true" />}
                  {localize('com_ui_approve')}
                </Button>
              </>
            ))}
        </div>
      )}
    </>
  );
}

function Outcome({
  record,
  decision,
}: {
  record: MCPReviewDetail;
  decision?: MCPReviewDecision;
}) {
  const localize = useLocalize();
  if (decision) {
    return (
      <Alert variant={decision.status === 'approved' ? 'success' : 'warning'} role="note">
        <p className="text-text-primary">
          {localize(
            decision.status === 'approved'
              ? 'com_ui_mcp_review_done_approved'
              : 'com_ui_mcp_review_done_rejected',
          )}
        </p>
      </Alert>
    );
  }
  if (record.status === 'pending') {
    return null;
  }
  const who = record.reviewerName ?? localize('com_ui_mcp_review_someone');
  const when = record.reviewedAt ? date(record.reviewedAt) : '';
  const listing = record.platform
    ? `/capability-hub/mcp/${encodeURIComponent(record.platform.serverName)}`
    : undefined;
  return (
    <Alert variant={record.status === 'approved' ? 'success' : 'warning'} role="note">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-text-primary min-w-0 space-y-1">
          <p>
            {localize(
              record.status === 'approved'
                ? 'com_ui_mcp_review_approved_by'
                : 'com_ui_mcp_review_rejected_by',
              { name: who, date: when },
            )}
            {record.status === 'approved' && record.version != null && (
              <> · {localize('com_ui_hub_version', { version: record.version })}</>
            )}
          </p>
          {record.reason && (
            <p className="text-text-secondary break-words whitespace-pre-wrap">
              {localize('com_ui_mcp_review_reason_value', { reason: record.reason })}
            </p>
          )}
        </div>
        {record.status === 'approved' && listing && (
          <Button asChild variant="outline" size="sm" className="shrink-0">
            <Link to={listing}>{localize('com_ui_hub_view_listing')}</Link>
          </Button>
        )}
      </div>
    </Alert>
  );
}

function Block({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="space-y-0.5">
        <h3 className="text-text-primary text-sm font-semibold">{title}</h3>
        {help && <p className="text-text-secondary text-xs">{help}</p>}
      </div>
      {children}
    </section>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:gap-4">
      <dt className="text-text-secondary w-40 shrink-0 text-sm">{term}</dt>
      <dd className="text-text-primary min-w-0 flex-1 text-sm break-words">{children}</dd>
    </div>
  );
}

function Missing() {
  const localize = useLocalize();
  return (
    <span className="text-text-tertiary italic">{localize('com_ui_mcp_review_not_provided')}</span>
  );
}

function List({ entries }: { entries?: string[] }) {
  if (!entries?.length) return <Missing />;
  return (
    <ul className="list-disc space-y-1 ps-4">
      {entries.map((entry, index) => (
        <li key={`${index}:${entry}`}>{entry}</li>
      ))}
    </ul>
  );
}

function Listing({ config }: { config: MCPOptions }) {
  const localize = useLocalize();
  const { listing } = config;
  return (
    <Block title={localize('com_ui_mcp_review_listing')} help={localize('com_ui_mcp_review_listing_help')}>
      <dl className="border-border-light divide-border-light divide-y rounded-xl border">
        <Row term={localize('com_ui_hub_short_description')}>
          {config.description || <Missing />}
        </Row>
        <Row term={localize('com_ui_hub_detailed_description')}>
          {listing?.overview ? (
            <div className="markdown max-w-none">
              <ReactMarkdown skipHtml disallowedElements={['img']}>
                {listing.overview}
              </ReactMarkdown>
            </div>
          ) : (
            <Missing />
          )}
        </Row>
        <Row term={localize('com_ui_hub_use_cases')}>
          <List entries={listing?.useCases} />
        </Row>
        <Row term={localize('com_ui_hub_examples')}>
          <List entries={listing?.examples} />
        </Row>
      </dl>
    </Block>
  );
}

function Connection({ config }: { config: MCPOptions }) {
  const localize = useLocalize();
  const url = 'url' in config ? config.url : undefined;
  const headers = 'headers' in config ? Object.entries(config.headers ?? {}) : [];
  const inputs = Object.values(config.customUserVars ?? {});
  const external = config.listing?.integration;
  return (
    <Block title={localize('com_ui_mcp_review_connection')}>
      <dl className="border-border-light divide-border-light divide-y rounded-xl border">
        <Row term={localize('com_ui_mcp_review_endpoint')}>
          {url ? (
            <span className="flex items-center gap-2">
              <code className="min-w-0 flex-1 font-mono break-all">{url}</code>
              <Copy value={url} label={localize('com_ui_mcp_review_endpoint')} />
            </span>
          ) : (
            <Missing />
          )}
        </Row>
        <Row term={localize('com_ui_hub_transport')}>{localize(transport(config.type))}</Row>
        <Row term={localize('com_ui_hub_authentication')}>{localize(access(config))}</Row>
        {inputs.length > 0 && (
          <Row term={localize('com_ui_mcp_review_user_inputs')}>
            <ul className="space-y-1">
              {inputs.map((input) => (
                <li key={input.title}>
                  <span className="font-medium">{input.title}</span>
                  {input.description && (
                    <span className="text-text-secondary"> · {input.description}</span>
                  )}
                </li>
              ))}
            </ul>
          </Row>
        )}
        {headers.length > 0 && (
          <Row term={localize('com_ui_mcp_review_headers')}>
            <ul className="space-y-1 font-mono text-xs">
              {headers.map(([header, value]) => (
                <li key={header} className="break-all">
                  <span className="text-text-secondary">{header}:</span> {value}
                </li>
              ))}
            </ul>
          </Row>
        )}
        <Row term={localize('com_ui_hub_fact_external')}>
          {external ? (
            <span className="space-y-1">
              <code className="block font-mono break-all">{external.url}</code>
              <span className="text-text-secondary block">{external.authentication}</span>
            </span>
          ) : (
            localize('com_ui_hub_external_none')
          )}
        </Row>
      </dl>
    </Block>
  );
}

function Raw({ record }: { record: MCPReviewDetail }) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-3">
      <CollapsibleTrigger
        appearance="disclosure"
        className="text-text-secondary hover:text-text-primary flex items-center text-sm font-medium"
      >
        <ChevronRight
          className={cn(
            disclosureChevronVariants(),
            'size-4 rtl:rotate-180',
            open && 'rotate-90 rtl:rotate-90',
          )}
          aria-hidden="true"
        />
        {localize('com_ui_mcp_review_raw')}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-2">
          <p className="text-text-secondary text-xs">
            {localize('com_ui_mcp_review_identifier', { name: record.serverName })}
          </p>
          <pre className="bg-surface-secondary text-text-primary max-h-80 overflow-auto rounded-lg p-3 font-mono text-xs">
            {JSON.stringify(record.config, null, 2)}
          </pre>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
