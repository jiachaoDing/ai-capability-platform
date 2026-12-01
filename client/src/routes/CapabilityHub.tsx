import { useEffect, useMemo } from 'react';
import { SearchX } from 'lucide-react';
import { Button, EmptyState, Skeleton } from '@librechat/client';
import { Link, useMatch, useNavigate, useSearchParams } from 'react-router-dom';
import {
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
import {
  activateCatalog,
  useAuthContext,
  useGetAgentsConfig,
  useHasAccess,
  useLocalize,
} from '~/hooks';
import MCPServerDialog from '~/components/SidePanel/MCPBuilder/MCPServerDialog';
import { useToolCatalog } from '~/components/SidePanel/Agents/Tools/hooks';
import Marketplace from '~/components/SidePanel/Agents/Tools/Marketplace';
import { useMCPPublicationCatalog } from '~/data-provider/MCP/queries';
import { useMCPReviews } from '~/data-provider/MCP/review';
import { useMcpCatalog } from '~/hooks/MCP/useMcpCatalog';
import { useAvailableToolsQuery } from '~/data-provider';
import Detail from '~/components/CapabilityHub/Detail';
import Card from '~/components/CapabilityHub/Card';
import Review from './Review';

const HUB_KINDS: readonly AgentItemKind[] = ['mcp', 'action'];
export default function CapabilityHub() {
  const localize = useLocalize();
  const match = useMatch('/capability-hub/mcp/:name/*');
  const name = match?.params.name;
  const editing = match?.params['*'] === 'edit';
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuthContext();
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
    config.isError || tools.isError || mcp.serversError || mcp.toolsError || publication.isError;
  const retry = () => {
    if (config.isError) void config.refetch();
    if (tools.isError) void tools.refetch();
    if (mcp.serversError) void mcp.refetchServers();
    if (mcp.toolsError) void mcp.refetchTools();
    if (publication.isError) void publication.refetch();
  };
  const loading =
    config.isLoading ||
    tools.isInitialLoading ||
    mcp.serversLoading ||
    publication.isInitialLoading;
  const ownership = (item: AgentItem) => {
    const dbId = servers?.[item.id]?.dbId;
    const status = dbId ? metadata?.originals[dbId] : undefined;
    return dbId && status ? { source: dbId, status } : undefined;
  };
  const publisher = (item: AgentItem) => {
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

  return (
    <main className="bg-surface-canvas flex h-full min-h-0 flex-col">
      <div hidden={Boolean(name)} className={name ? 'hidden' : 'contents'}>
        <h1 className="sr-only">{localize('com_ui_capability_hub')}</h1>
        <Marketplace
          catalog={market}
          ownedCatalog={originals}
          kinds={HUB_KINDS}
          review={
            reviewer
              ? {
                  count: pending.data?.pages[0]?.pendingCount,
                  content: <Review user={reviewer} />,
                }
              : undefined
          }
          loading={loading}
          retry={hasError ? retry : undefined}
          renderCard={(card, favorite, toggle) => (
            <Card
              item={card}
              publisher={publisher(card)}
              favorite={favorite}
              toggle={toggle}
              status={ownership(card)?.status}
            />
          )}
        />
      </div>
      {name && (
        // A stable gutter keeps the page from shifting sideways when a tab grows past the fold.
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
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
                edit={definition ? `${path}/edit` : undefined}
                owner={original ? ownership(original) : undefined}
              />
              {editing && definition && (
                <MCPServerDialog
                  open
                  server={definition}
                  tab={params.get('tab') ?? undefined}
                  onOpenChange={(open) => {
                    if (!open) navigate(path, { replace: true });
                  }}
                />
              )}
            </>
          ) : (
            <Missing loading={loading} failed={hasError} retry={retry} />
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
}: {
  loading: boolean;
  failed: boolean;
  retry: () => void;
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
              <Link to="/capability-hub">{localize('com_ui_hub_back')}</Link>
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
