import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState } from '@librechat/client';
import { Bot, Check, MessageSquare } from 'lucide-react';
import { dataService, QueryKeys } from 'librechat-data-provider';
import type {
  MCPListing,
  MCPPublicationStatus,
  MCPServerDBObjectResponse,
} from 'librechat-data-provider';
import type { McpItem } from '~/components/SidePanel/Agents/Tools/items/types';
import type { MCPConnectionView } from '~/hooks/MCP/connection';
import type { Location } from './Layout';
import Layout, { OwnerNotice, PlatformUsage, Section } from './Layout';
import ToolCatalog from '~/components/MCP/ToolCatalog';
import { useAuthContext, useLocalize } from '~/hooks';
import Connect from '~/components/MCP/Connect';
import { access, transport } from './status';
import Copy from './Copy';

export interface Owner {
  /** Database id of the private original the viewer made. */
  source: string;
  status: MCPPublicationStatus;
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
  const needsConnection =
    view?.state === 'needs_authorization' ||
    view?.state === 'needs_configuration' ||
    (!view?.canUse &&
      (Boolean(server.requiresOAuth) ||
        Boolean(server.apiKey) ||
        Object.keys(server.customUserVars ?? {}).length > 0));
  const chat = server.chatMenu !== false;

  const type = localize('com_ui_hub_type_mcp');
  return (
    <Layout
      item={item}
      type={type}
      publisher={publisher}
      summary={item.description}
      status={owner?.status}
      back={back}
      actions={
        <>
          <Connect server={item.id} label="com_ui_hub_connect" quiet />
          {edit && (
            <Button asChild variant="outline">
              <Link to={edit}>{localize('com_ui_edit')}</Link>
            </Button>
          )}
        </>
      }
      notice={owner && <PublicationNotice owner={owner} edit={edit} search={back.search} />}
      overview={<Overview listing={listing} />}
      tools={
        <ToolCatalog
          server={item.id}
          needsConnection={needsConnection}
          deferred={server.requestScoped}
          failed={view?.state === 'failed' || view?.state === 'error'}
        />
      }
      integration={<Integration name={item.name} config={listing?.integration} chat={chat} />}
      facts={[
        [localize('com_ui_hub_fact_type'), type],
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
  );
}

function PublicationNotice({
  owner,
  edit,
  search,
}: {
  owner: Owner;
  edit?: Location;
  search: string;
}) {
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
    <OwnerNotice
      status={owner.status}
      message={localize(messages[owner.status], { version: live?.version ?? 1 })}
      reason={reason}
      listing={listing}
      publish={publish}
    />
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
      <PlatformUsage
        name={name}
        chat={chat ? localize('com_ui_hub_chat_usage', { name }) : undefined}
      />
      <Section title={localize('com_ui_hub_external_usage')}>
        {!config ? (
          <div className="border-border-light rounded-xl border border-dashed">
            <EmptyState icon={Bot} description={localize('com_ui_hub_external_empty')} />
          </div>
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
