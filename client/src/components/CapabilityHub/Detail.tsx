import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { useQuery } from '@tanstack/react-query';
import { dataService, QueryKeys } from 'librechat-data-provider';
import { ArrowLeft, Bot, Check, MessageSquare } from 'lucide-react';
import {
  Alert,
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  EmptyState,
} from '@librechat/client';
import type {
  MCPListing,
  MCPPublicationStatus,
  MCPServerDBObjectResponse,
} from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { McpItem } from '~/components/SidePanel/Agents/Tools/items/types';
import type { MCPConnectionView } from '~/hooks/MCP/connection';
import { ItemIconView } from '~/components/SidePanel/Agents/Tools/ToolCard';
import { useAuthContext, useLocalize, useToolFavorites } from '~/hooks';
import { access, publication, transport } from './status';
import ToolCatalog from '~/components/MCP/ToolCatalog';
import Connect from '~/components/MCP/Connect';
import { tabList, tabTrigger } from './tabs';
import { Favorite } from './Card';
import Copy from './Copy';
import Pill from './Pill';

export interface Owner {
  /** Database id of the private original the viewer made. */
  source: string;
  status: MCPPublicationStatus;
}

interface Location {
  pathname: string;
  search: string;
}

export default function Detail({
  item,
  publisher,
  server,
  listing,
  view,
  back,
  edit,
  owner,
}: {
  item: McpItem;
  publisher: string;
  server: MCPServerDBObjectResponse;
  listing?: MCPListing;
  view?: MCPConnectionView;
  back: Location;
  edit?: Location;
  owner?: Owner;
}) {
  const localize = useLocalize();
  const favorites = useToolFavorites();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [item.id]);
  const needsConnection =
    view?.state === 'needs_authorization' ||
    view?.state === 'needs_configuration' ||
    (!view?.canUse &&
      (Boolean(server.requiresOAuth) ||
        Boolean(server.apiKey) ||
        Object.keys(server.customUserVars ?? {}).length > 0));
  const chat = server.chatMenu !== false;

  return (
    <article className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <Link
        to={back}
        className="text-text-secondary hover:text-text-primary focus-visible:ring-ring-primary inline-flex items-center gap-1.5 rounded-md text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
        {localize('com_ui_capability_hub')}
      </Link>

      <header className="mt-6 flex flex-col gap-5 md:flex-row md:items-start">
        <ItemIconView item={item} size="lg" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1
              ref={heading}
              tabIndex={-1}
              className="text-text-primary text-2xl font-semibold break-words focus:outline-none"
            >
              {item.name}
            </h1>
            {owner && (
              <Pill tone={publication[owner.status].tone}>
                {localize(publication[owner.status].label)}
              </Pill>
            )}
          </div>
          <p className="text-text-secondary text-sm">
            {localize('com_ui_hub_type_mcp')} · {localize('com_ui_hub_by', { name: publisher })}
          </p>
          {item.description && (
            <p className="text-text-primary max-w-2xl pt-1 break-words">{item.description}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
          <Connect server={item.id} label="com_ui_hub_connect" quiet />
          {edit && (
            <Button asChild variant="outline">
              <Link to={edit}>{localize('com_ui_edit')}</Link>
            </Button>
          )}
          <Favorite
            name={item.name}
            favorite={favorites.isFavorite(item)}
            toggle={() => void favorites.toggle(item)}
            className="size-10"
          />
        </div>
      </header>

      {owner && <OwnerNotice owner={owner} edit={edit} search={back.search} />}

      <div className="mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_15rem]">
        <Tabs defaultValue="overview" activationMode="manual" className="min-w-0">
          <TabsList aria-label={localize('com_ui_hub_sections')} className={tabList}>
            <TabsTrigger value="overview" className={tabTrigger}>
              {localize('com_ui_hub_overview')}
            </TabsTrigger>
            <TabsTrigger value="tools" className={tabTrigger}>
              {localize('com_ui_tools')}
            </TabsTrigger>
            <TabsTrigger value="integration" className={tabTrigger}>
              {localize('com_ui_hub_integration')}
            </TabsTrigger>
          </TabsList>
          {/* A shared floor keeps the page from collapsing and springing back between tabs. */}
          <TabsContent value="overview" className="mt-0 min-h-80 rounded-none px-0 py-6">
            <Overview listing={listing} />
          </TabsContent>
          <TabsContent value="tools" className="mt-0 min-h-80 rounded-none px-0 py-6">
            <ToolCatalog
              server={item.id}
              needsConnection={needsConnection}
              deferred={server.requestScoped}
              failed={view?.state === 'failed' || view?.state === 'error'}
            />
          </TabsContent>
          <TabsContent value="integration" className="mt-0 min-h-80 rounded-none px-0 py-6">
            <Integration name={item.name} config={listing?.integration} chat={chat} />
          </TabsContent>
        </Tabs>
        <Facts
          entries={[
            [localize('com_ui_hub_fact_type'), localize('com_ui_hub_type_mcp')],
            [localize('com_ui_hub_fact_access'), localize(access(server))],
            ...(item.toolCount > 0
              ? [[localize('com_ui_tools'), String(item.toolCount)] as [string, string]]
              : []),
            [
              localize('com_ui_hub_fact_available'),
              [
                ...(chat ? [localize('com_ui_hub_surface_chat')] : []),
                localize('com_ui_hub_surface_agents'),
              ].join(' · '),
            ],
            [
              localize('com_ui_hub_fact_external'),
              localize(
                listing?.integration ? 'com_ui_hub_external_offered' : 'com_ui_hub_external_none',
              ),
            ],
          ]}
        />
      </div>
    </article>
  );
}

function Facts({ entries }: { entries: Array<[string, string]> }) {
  const localize = useLocalize();
  return (
    <aside aria-label={localize('com_ui_details')} className="lg:pt-1">
      <h2 className="text-text-secondary mb-3 text-xs font-medium tracking-wide uppercase">
        {localize('com_ui_details')}
      </h2>
      <dl className="border-border-light divide-border-light divide-y border-y text-sm lg:border-b-0">
        {entries.map(([term, value]) => (
          <div key={term} className="flex justify-between gap-4 py-2.5 lg:flex-col lg:gap-0.5">
            <dt className="text-text-secondary">{term}</dt>
            <dd className="text-text-primary text-end lg:text-start">{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

function OwnerNotice({ owner, edit, search }: { owner: Owner; edit?: Location; search: string }) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const query = useQuery(
    [QueryKeys.mcpPublication, user?.id, owner.source],
    () => dataService.getMCPPublication(owner.source),
    { enabled: user?.id != null && owner.status !== 'unpublished', retry: false },
  );
  const live = query.data?.published;
  const reason = owner.status === 'rejected' ? query.data?.review?.reason : undefined;
  const messages = {
    unpublished: 'com_ui_hub_owner_draft',
    pending: live ? 'com_ui_hub_owner_pending_update' : 'com_ui_hub_owner_pending',
    approved: 'com_ui_hub_owner_published',
    rejected: 'com_ui_hub_owner_rejected',
  } as const;
  const tones = {
    unpublished: 'neutral',
    pending: 'info',
    approved: 'success',
    rejected: 'warning',
  } as const;
  const listing = live?.serverName
    ? { pathname: `/capability-hub/mcp/${encodeURIComponent(live.serverName)}`, search }
    : undefined;
  const params = new URLSearchParams(search);
  params.set('tab', 'publishing');
  const publish =
    edit && owner.status !== 'pending'
      ? { pathname: edit.pathname, search: params.toString() }
      : undefined;
  return (
    <Alert variant={tones[owner.status]} role="status" className="mt-6 items-center">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-text-primary">
            {localize(messages[owner.status], { version: live?.version ?? 1 })}
          </p>
          {reason && (
            <p className="text-text-secondary break-words whitespace-pre-wrap">
              {localize('com_ui_mcp_review_reason_value', { reason })}
            </p>
          )}
        </div>
        {(listing || publish) && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {listing && (
              <Button asChild variant="outline" size="sm">
                <Link to={listing}>{localize('com_ui_hub_view_listing')}</Link>
              </Button>
            )}
            {publish && (
              <Button asChild variant="outline" size="sm">
                <Link to={publish}>{localize('com_ui_hub_manage_publishing')}</Link>
              </Button>
            )}
          </div>
        )}
      </div>
    </Alert>
  );
}

function Overview({ listing }: { listing?: MCPListing }) {
  const localize = useLocalize();
  const empty = !listing?.overview && !listing?.useCases?.length && !listing?.examples?.length;
  if (empty) {
    return <p className="text-text-secondary text-sm">{localize('com_ui_hub_overview_empty')}</p>;
  }
  return (
    <div className="space-y-8">
      {listing?.overview && (
        <Section title={localize('com_ui_hub_about')}>
          <div className="markdown text-text-primary max-w-none text-sm break-words">
            <ReactMarkdown skipHtml disallowedElements={['img']}>
              {listing.overview}
            </ReactMarkdown>
          </div>
        </Section>
      )}
      {!!listing?.useCases?.length && (
        <Section title={localize('com_ui_hub_use_cases')}>
          <ul className="space-y-2">
            {listing.useCases.map((entry, index) => (
              <li key={`${index}:${entry}`} className="flex gap-2.5 text-sm">
                <Check className="text-status-success mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="text-text-primary break-words">{entry}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {!!listing?.examples?.length && (
        <Section title={localize('com_ui_hub_examples')}>
          <ul className="space-y-2">
            {listing.examples.map((entry, index) => (
              <li
                key={`${index}:${entry}`}
                className="bg-surface-secondary group/example flex items-start gap-2 rounded-xl py-2 ps-4 pe-2"
              >
                <MessageSquare
                  className="text-text-tertiary mt-1.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span className="text-text-primary min-w-0 flex-1 py-1 text-sm break-words">
                  {entry}
                </span>
                <Copy value={entry} label={entry} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-text-primary text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Integration({
  name,
  config,
  chat,
}: {
  name: string;
  config?: MCPListing['integration'];
  chat: boolean;
}) {
  const localize = useLocalize();
  return (
    <div className="space-y-8">
      <Section title={localize('com_ui_hub_platform_usage')}>
        <ul className="border-border-light divide-border-light divide-y rounded-xl border">
          {chat && (
            <Usage icon={<MessageSquare className="size-4" aria-hidden="true" />}>
              <p className="text-text-primary text-sm font-medium">
                {localize('com_ui_hub_surface_chat')}
              </p>
              <p className="text-text-secondary text-sm">
                {localize('com_ui_hub_chat_usage', { name })}
              </p>
            </Usage>
          )}
          <Usage icon={<Bot className="size-4" aria-hidden="true" />}>
            <p className="text-text-primary text-sm font-medium">
              {localize('com_ui_hub_surface_agents')}
            </p>
            <p className="text-text-secondary text-sm">
              {localize('com_ui_hub_builder_usage', { name })}
            </p>
          </Usage>
        </ul>
      </Section>
      <Section title={localize('com_ui_hub_external_usage')}>
        {!config ? (
          <EmptyState
            className="border-border-light rounded-xl border border-dashed py-8"
            icon={Bot}
            description={localize('com_ui_hub_external_empty')}
          />
        ) : (
          <div className="space-y-3">
            <p className="text-text-secondary text-sm">{localize('com_ui_hub_external_steps')}</p>
            <dl className="border-border-light divide-border-light divide-y rounded-xl border text-sm">
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                <dt className="text-text-secondary w-32 shrink-0">
                  {localize('com_ui_hub_public_url')}
                </dt>
                <dd className="flex min-w-0 flex-1 items-center gap-2">
                  <code className="text-text-primary min-w-0 flex-1 font-mono text-sm break-all">
                    {config.url}
                  </code>
                  <Copy value={config.url} label={localize('com_ui_hub_public_url')} />
                </dd>
              </div>
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:gap-4">
                <dt className="text-text-secondary w-32 shrink-0">
                  {localize('com_ui_hub_transport')}
                </dt>
                <dd className="text-text-primary">{localize(transport(config.transport))}</dd>
              </div>
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:gap-4">
                <dt className="text-text-secondary w-32 shrink-0">
                  {localize('com_ui_hub_authentication')}
                </dt>
                <dd className="text-text-primary break-words whitespace-pre-wrap">
                  {config.authentication}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </Section>
    </div>
  );
}

function Usage({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3 px-4 py-3">
      <span className="bg-surface-secondary text-text-secondary flex size-8 shrink-0 items-center justify-center rounded-lg">
        {icon}
      </span>
      <div className="min-w-0 space-y-0.5">{children}</div>
    </li>
  );
}
