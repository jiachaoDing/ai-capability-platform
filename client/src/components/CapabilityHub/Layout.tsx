import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bot, MessageSquare } from 'lucide-react';
import { Alert, Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@librechat/client';
import type { MCPPublicationStatus } from 'librechat-data-provider';
import type { ReactNode, RefObject } from 'react';
import type { AgentItem } from '~/components/SidePanel/Agents/Tools/items/types';
import { ItemIconView } from '~/components/SidePanel/Agents/Tools/ToolCard';
import { useLocalize, useToolFavorites } from '~/hooks';
import { publication } from './status';
import { Favorite } from './Card';
import Pill from './Pill';

export interface Location {
  pathname: string;
  search: string;
}

export function OwnerNotice({
  status,
  message,
  reason,
  listing,
  publish,
  publishRef,
}: {
  status: MCPPublicationStatus;
  message: string;
  reason?: string;
  listing?: Location;
  publish?: Location;
  publishRef?: RefObject<HTMLAnchorElement>;
}) {
  const localize = useLocalize();
  return (
    <Alert variant={publication[status].tone} role="status" className="mt-6 items-center">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-text-primary">{message}</p>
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
                <Link ref={publishRef} to={publish}>
                  {localize('com_ui_hub_manage_publishing')}
                </Link>
              </Button>
            )}
          </div>
        )}
      </div>
    </Alert>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-text-primary text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function PlatformUsage({ name, chat }: { name: string; chat?: string }) {
  const localize = useLocalize();
  return (
    <Section title={localize('com_ui_hub_platform_usage')}>
      <ul className="border-border-light divide-border-light divide-y rounded-xl border">
        {chat && (
          <Usage icon={<MessageSquare className="size-4" aria-hidden="true" />}>
            <p className="text-text-primary text-sm font-medium">
              {localize('com_ui_hub_surface_chat')}
            </p>
            <p className="text-text-secondary text-sm">{chat}</p>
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

export default function Layout({
  item,
  type,
  publisher,
  summary,
  status,
  back,
  actions,
  notice,
  overview,
  tools,
  integration,
  facts,
}: {
  item: AgentItem;
  type: string;
  publisher: string;
  summary?: string;
  status?: MCPPublicationStatus;
  back: Location;
  actions: ReactNode;
  notice?: ReactNode;
  overview: ReactNode;
  tools: ReactNode;
  integration: ReactNode;
  facts: Array<[string, string]>;
}) {
  const localize = useLocalize();
  const favorites = useToolFavorites();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [item.id]);
  const state = status ? publication[status] : undefined;
  const tabs = [
    { id: 'overview', label: localize('com_ui_hub_overview'), content: overview },
    { id: 'tools', label: localize('com_ui_tools'), content: tools },
    { id: 'integration', label: localize('com_ui_hub_integration'), content: integration },
  ];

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
            {state && <Pill tone={state.tone}>{localize(state.label)}</Pill>}
          </div>
          <p className="text-text-secondary text-sm">
            {type} · {localize('com_ui_hub_by', { name: publisher })}
          </p>
          {summary && <p className="text-text-primary max-w-2xl pt-1 break-words">{summary}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
          {actions}
          <Favorite
            name={item.name}
            favorite={favorites.isFavorite(item)}
            toggle={() => void favorites.toggle(item)}
            className="size-10"
          />
        </div>
      </header>
      {notice}
      <div className="mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_15rem]">
        <Tabs key={item.id} defaultValue="overview" activationMode="manual" className="min-w-0">
          <TabsList aria-label={localize('com_ui_hub_sections')} variant="underline">
            {tabs.map(({ id, label }) => (
              <TabsTrigger key={id} value={id} variant="underline">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          {tabs.map(({ id, content }) => (
            <TabsContent key={id} value={id} variant="underline" className="min-h-80">
              {content}
            </TabsContent>
          ))}
        </Tabs>
        <aside aria-label={localize('com_ui_details')} className="lg:pt-1">
          <h2 className="text-text-secondary mb-3 text-xs font-medium tracking-wide uppercase">
            {localize('com_ui_details')}
          </h2>
          <dl className="border-border-light divide-border-light divide-y border-y text-sm lg:border-b-0">
            {facts.map(([term, value]) => (
              <div key={term} className="flex justify-between gap-4 py-2.5 lg:flex-col lg:gap-0.5">
                <dt className="text-text-secondary">{term}</dt>
                <dd className="text-text-primary text-end lg:text-start">{value}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </article>
  );
}
