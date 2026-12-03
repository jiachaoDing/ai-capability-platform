import { useEffect, useMemo, useRef, useState } from 'react';
import { SearchX } from 'lucide-react';
import { Link, useMatch, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Button,
  EmptyState,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@librechat/client';
import {
  AgentCapabilities,
  defaultAgentCapabilities,
  EModelEndpoint,
  hasPermissions,
  PermissionBits,
  Permissions,
  PermissionTypes,
  SystemRoles,
} from 'librechat-data-provider';
import type {
  AgentItem,
  AgentItemKind,
  McpItem,
} from '~/components/SidePanel/Agents/Tools/items/types';
import type { MarketplaceKind } from '~/components/SidePanel/Agents/Tools/MarketplaceSidebar';
import type { MarketplaceSection } from '~/components/SidePanel/Agents/Tools/Marketplace';
import {
  activateCatalog,
  useAuthContext,
  useGetAgentsConfig,
  useHasAccess,
  useLocalize,
  useShowMarketplace,
} from '~/hooks';
import {
  useActionCatalog,
  useActionDetail,
  useActionReviews,
} from '~/data-provider/Actions/catalog';
import MCPServerDialog from '~/components/SidePanel/MCPBuilder/MCPServerDialog';
import { ActionForm, actionItem } from '~/components/CapabilityHub/Action';
import { useToolCatalog } from '~/components/SidePanel/Agents/Tools/hooks';
import Marketplace from '~/components/SidePanel/Agents/Tools/Marketplace';
import { useMCPPublicationCatalog } from '~/data-provider/MCP/queries';
import ActionReview from '~/components/CapabilityHub/ActionReview';
import ActionDetail from '~/components/CapabilityHub/ActionDetail';
import AgentMarketplace from '~/components/Agents/Marketplace';
import AgentHost from '~/components/CapabilityHub/AgentHost';
import { useMCPReviews } from '~/data-provider/MCP/review';
import { useMcpCatalog } from '~/hooks/MCP/useMcpCatalog';
import { useAvailableToolsQuery } from '~/data-provider';
import useDocumentTitle from '~/hooks/useDocumentTitle';
import Detail from '~/components/CapabilityHub/Detail';
import Agents from '~/components/CapabilityHub/Agents';
import Card from '~/components/CapabilityHub/Card';
import Review from './Review';

const HUB_KINDS: readonly AgentItemKind[] = ['mcp', 'action'];
export default function CapabilityHub() {
  const localize = useLocalize();
  useDocumentTitle(`${localize('com_ui_capability_hub')} | LibreChat`);
  const match = useMatch('/capability-hub/mcp/:name/*');
  const name = match?.params.name;
  const editing = match?.params['*'] === 'edit';
  const actionMatch = useMatch('/capability-hub/action/:id/*');
  const creatingAction = actionMatch?.params.id === 'new';
  const actionId = creatingAction ? undefined : actionMatch?.params.id;
  const [actionDialogOpen, setActionDialogOpen] = useState(false);
  const actionTrigger = useRef<HTMLButtonElement | null>(null);
  const [params, setParams] = useSearchParams();
  const actionTab = params.get('tab') === 'publishing' ? 'publishing' : 'general';
  const navigate = useNavigate();
  const { user } = useAuthContext();
  const showAgents = useShowMarketplace();
  const reviewer = user?.role === SystemRoles.ADMIN ? user.id : undefined;
  const pending = useMCPReviews(reviewer, 'pending');
  const hasMcpAccess = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.USE,
  });
  const canCreate = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.CREATE,
  });
  const publication = useMCPPublicationCatalog(user, hasMcpAccess);
  const config = useGetAgentsConfig();
  const actionEnabled = (config.agentsConfig?.capabilities ?? defaultAgentCapabilities).includes(
    AgentCapabilities.actions,
  );
  const canUseAction = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.USE,
  });
  const canCreateAction = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });
  const actionCreationAllowed = actionEnabled && canUseAction && canCreateAction;
  const actions = useActionCatalog(actionEnabled && canUseAction);
  const action = useActionDetail(actionEnabled && canUseAction ? actionId : undefined);
  const actionReviews = useActionReviews();
  const tools = useAvailableToolsQuery(EModelEndpoint.agents);
  const mcp = useMcpCatalog(true);
  const catalog = useToolCatalog({
    agentsConfig: config.agentsConfig,
    regularTools: tools.data,
    mcpServersMap: mcp.mcpServersMap,
  });

  const metadata = hasMcpAccess && !publication.isError ? publication.data : undefined;
  const servers = mcp.availableMCPServersMap;
  const { market, originals } = useMemo(() => {
    const market: McpItem[] = [];
    const originals: McpItem[] = [];
    const listed = new Set(metadata?.listed);
    for (const item of catalog) {
      const server = servers?.[item.id];
      if (item.kind !== 'mcp' || !server) {
        continue;
      }
      const { dbId, source } = server;
      if (source === 'yaml' || source === 'config' || (dbId && listed.has(dbId))) {
        const entry = dbId ? metadata?.entries?.[dbId] : undefined;
        const description = entry?.description ?? server.description ?? '';
        market.push({ ...item, name: entry?.title || item.name, description });
      } else if (dbId && metadata?.originals[dbId]) {
        originals.push({ ...item, description: server.description ?? '' });
      }
    }
    return { market, originals };
  }, [catalog, metadata, servers]);

  useEffect(() => {
    activateCatalog('mcpServers');
    activateCatalog('mcpTools');
  }, []);

  const hasError =
    config.isError ||
    tools.isError ||
    mcp.serversError ||
    mcp.toolsError ||
    publication.isError ||
    actions.isError;
  const retry = () => {
    if (config.isError) void config.refetch();
    if (tools.isError) void tools.refetch();
    if (mcp.serversError) void mcp.refetchServers();
    if (mcp.toolsError) void mcp.refetchTools();
    if (publication.isError) void publication.refetch();
    if (actions.isError) void actions.refetch();
  };
  const loading =
    config.isLoading ||
    tools.isInitialLoading ||
    mcp.serversLoading ||
    publication.isInitialLoading ||
    actions.isInitialLoading;
  const ownership = (item: AgentItem) => {
    const dbId = servers?.[item.id]?.dbId;
    const status = dbId ? metadata?.originals[dbId] : undefined;
    return dbId && status ? { source: dbId, status } : undefined;
  };
  const publisher = (item: AgentItem) => {
    if (item.kind === 'action') {
      return item.catalogAction?.private
        ? user?.name || user?.username || localize('com_ui_hub_you')
        : localize('com_ui_hub_publisher');
    }
    const server = servers?.[item.id];
    if (server?.source === 'yaml' || server?.source === 'config') {
      return localize('com_ui_hub_platform');
    }
    if (ownership(item)) {
      return user?.name || user?.username || localize('com_ui_hub_you');
    }
    return (
      (server?.dbId && metadata?.entries?.[server.dbId]?.publisherName) ||
      localize('com_ui_hub_publisher')
    );
  };
  const original = name ? originals.find((item) => item.id === name) : undefined;
  const item = original ?? (name ? market.find((entry) => entry.id === name) : undefined);
  const server = item ? servers?.[item.id] : undefined;
  const entry = server?.dbId ? metadata?.entries?.[server.dbId] : undefined;
  const definition =
    original && canCreate
      ? mcp.availableMCPServers.find(
          (candidate) =>
            candidate.serverName === original.id &&
            hasPermissions(candidate.effectivePermissions, PermissionBits.EDIT),
        )
      : undefined;
  const path = item ? `/capability-hub/mcp/${encodeURIComponent(item.id)}` : '';
  const list = new URLSearchParams(params);
  list.delete('tab');
  const search = list.toString();
  const back = { pathname: '/capability-hub', search };
  const detailOpen = Boolean(name || actionId);
  const view = params.get('view');
  const section =
    view === 'mine' || view === 'favorites' || (view === 'review' && reviewer)
      ? view
      : 'marketplace';
  const type = params.get('kind');
  const kind =
    section === 'marketplace' &&
    (type === 'mcp' || type === 'action' || (type === 'agent' && showAgents))
      ? type
      : 'all';
  const term = params.get('q') ?? '';
  const browse = (section: MarketplaceSection, kind: MarketplaceKind) => {
    const next = new URLSearchParams(params);
    if (section === 'marketplace') next.delete('view');
    else next.set('view', section);
    if (kind === 'all') next.delete('kind');
    else next.set('kind', kind);
    if (kind !== 'agent') {
      next.delete('category');
      next.delete('sort');
      next.delete('mine');
    }
    if (next.toString() !== params.toString()) setParams(next);
  };
  const marketplace = (
    <Marketplace
      catalog={[
        ...market,
        ...(actions.data ?? []).filter((entry) => !entry.private).map(actionItem),
      ]}
      ownedCatalog={[
        ...originals,
        ...(actions.data ?? []).filter((entry) => entry.private).map(actionItem),
      ]}
      kinds={HUB_KINDS}
      onCreateAction={
        actionCreationAllowed
          ? (trigger) => {
              actionTrigger.current = trigger;
              setActionDialogOpen(true);
            }
          : undefined
      }
      review={
        reviewer
          ? {
              count:
                (pending.data?.pages[0]?.pendingCount ?? 0) + (actionReviews.data?.length ?? 0),
              content: actionEnabled ? (
                <Tabs defaultValue="mcp" className="mx-auto w-full max-w-4xl">
                  <TabsList>
                    <TabsTrigger value="mcp">{localize('com_ui_mcp_servers')}</TabsTrigger>
                    <TabsTrigger value="action">
                      {localize('com_ui_tools_kind_actions')}
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="mcp">
                    <Review user={reviewer} />
                  </TabsContent>
                  <TabsContent value="action">
                    <ActionReview />
                  </TabsContent>
                </Tabs>
              ) : (
                <Review user={reviewer} />
              ),
            }
          : undefined
      }
      loading={loading}
      retry={hasError ? retry : undefined}
      browse={{
        section,
        kind,
        search: term,
        onBrowse: browse,
        onSearch: (value) => {
          const next = new URLSearchParams(params);
          if (value) next.set('q', value);
          else next.delete('q');
          setParams(next, { replace: true });
        },
      }}
      native={
        showAgents
          ? {
              grid: !detailOpen && <AgentMarketplace search={term} />,
              renderMixed: (view, search, catalog) =>
                detailOpen ? catalog() : <Agents view={view} search={search} catalog={catalog} />,
            }
          : undefined
      }
      renderCard={(card, favorite, toggle) => {
        const status =
          card.kind === 'action' ? card.catalogAction?.status : ownership(card)?.status;
        return (
          <Card
            item={card}
            publisher={publisher(card)}
            favorite={favorite}
            toggle={toggle}
            status={status === 'draft' ? 'unpublished' : status}
            search={search}
          />
        );
      }}
    />
  );

  return (
    <main className="bg-surface-canvas flex h-full min-h-0 flex-col">
      <div hidden={detailOpen} className={detailOpen ? 'hidden' : 'contents'}>
        <h1 className="sr-only">{localize('com_ui_capability_hub')}</h1>
        {showAgents ? <AgentHost>{marketplace}</AgentHost> : marketplace}
      </div>
      {actionCreationAllowed && (actionDialogOpen || creatingAction) && (
        <ActionForm
          trigger={actionTrigger}
          close={() => {
            setActionDialogOpen(false);
            if (creatingAction) navigate(back, { replace: true });
          }}
        />
      )}
      {actionId && (
        <div className="min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto">
          {action.data ? (
            <ActionDetail
              key={action.data.id}
              action={action.data}
              publisher={publisher(actionItem(action.data))}
              back={back}
              canEdit={action.data.private && canCreateAction}
              editing={actionMatch?.params['*'] === 'edit' ? actionTab : undefined}
            />
          ) : (
            <Missing
              loading={action.isInitialLoading || config.isLoading}
              failed={action.isError}
              retry={() => void action.refetch()}
              back={back}
            />
          )}
        </div>
      )}
      {name && (
        // A stable gutter keeps the page from shifting sideways when a tab grows past the fold.
        <div className="min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto">
          {item && server ? (
            <>
              <Detail
                item={item}
                publisher={publisher(item)}
                server={server}
                listing={
                  entry?.listing ??
                  (original || server.source === 'yaml' || server.source === 'config'
                    ? server.listing
                    : undefined)
                }
                view={mcp.connectionViews?.[item.id]}
                back={back}
                edit={definition ? { pathname: `${path}/edit`, search } : undefined}
                owner={original ? ownership(original) : undefined}
              />
              {editing && definition && (
                <MCPServerDialog
                  open
                  server={definition}
                  tab={params.get('tab') ?? undefined}
                  onOpenChange={(open) => {
                    if (!open) navigate({ pathname: path, search }, { replace: true });
                  }}
                />
              )}
            </>
          ) : (
            <Missing loading={loading} failed={hasError} retry={retry} back={back} />
          )}
        </div>
      )}
    </main>
  );
}

function Missing({
  loading,
  failed,
  retry,
  back,
}: {
  loading: boolean;
  failed: boolean;
  retry: () => void;
  back: { pathname: string; search: string };
}) {
  const localize = useLocalize();
  if (loading) {
    return (
      <div
        role="status"
        aria-label={localize('com_ui_loading')}
        className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8"
      >
        <Skeleton className="h-4 w-32" />
        <div className="flex gap-5">
          <Skeleton className="size-14 shrink-0 rounded-2xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-7 w-1/3" />
            <Skeleton className="h-4 w-1/4" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }
  return (
    <div role={failed ? 'alert' : 'status'} className="mx-auto max-w-5xl px-4 py-16">
      <EmptyState
        icon={SearchX}
        title={localize(failed ? 'com_ui_tools_marketplace_load_error' : 'com_ui_hub_not_found')}
        description={failed ? undefined : localize('com_ui_hub_not_found_help')}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild variant="outline">
              <Link to={back}>{localize('com_ui_hub_back')}</Link>
            </Button>
            {failed && (
              <Button type="button" onClick={retry}>
                {localize('com_ui_retry')}
              </Button>
            )}
          </div>
        }
      />
    </div>
  );
}
