import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  dataService,
  EModelEndpoint,
  Permissions,
  PermissionTypes,
  QueryKeys,
  SystemRoles,
} from 'librechat-data-provider';
import type { AgentItem, AgentItemKind } from '~/components/SidePanel/Agents/Tools/items/types';
import {
  activateCatalog,
  useAuthContext,
  useGetAgentsConfig,
  useHasAccess,
  useLocalize,
} from '~/hooks';
import ItemDialog from '~/components/SidePanel/Agents/Tools/ItemDialog/ItemDialog';
import { useToolCatalog } from '~/components/SidePanel/Agents/Tools/hooks';
import Marketplace from '~/components/SidePanel/Agents/Tools/Marketplace';
import { useMCPReviews } from '~/data-provider/MCP/review';
import { useMcpCatalog } from '~/hooks/MCP/useMcpCatalog';
import { useAvailableToolsQuery } from '~/data-provider';
import Review from './Review';

const HUB_KINDS: readonly AgentItemKind[] = ['mcp', 'action'];
const publicationLabels = {
  unpublished: { label: 'com_ui_mcp_publish_unpublished', tone: 'bg-border-medium' },
  pending: { label: 'com_ui_mcp_publish_pending', tone: 'bg-status-warning' },
  approved: { label: 'com_ui_mcp_review_approved', tone: 'bg-status-success' },
  rejected: { label: 'com_ui_mcp_review_rejected', tone: 'bg-status-error' },
} as const;

export default function CapabilityHub() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const reviewer = user?.role === SystemRoles.ADMIN ? user.id : undefined;
  const pending = useMCPReviews(reviewer, 'pending');
  const hasMcpAccess = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.USE,
  });
  const publication = useQuery(
    [QueryKeys.mcpPublicationCatalog, user?.id, user?.tenantId],
    dataService.getMCPPublicationCatalog,
    {
      enabled: user?.id != null && hasMcpAccess,
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
  );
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
    const market: AgentItem[] = [];
    const originals: AgentItem[] = [];
    const listed = new Set(metadata?.listed);
    for (const item of catalog) {
      const server = item.kind === 'mcp' ? servers?.[item.id] : undefined;
      if (!server) {
        continue;
      }
      const { dbId, source } = server;
      if (source === 'yaml' || source === 'config' || (dbId && listed.has(dbId))) {
        market.push(item);
      } else if (dbId && metadata?.originals[dbId]) {
        originals.push(item);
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

  return (
    <main className="bg-surface-canvas flex h-full min-h-0 flex-col">
      <h1 className="sr-only">{localize('com_ui_capability_hub')}</h1>
      <Marketplace
        catalog={market}
        ownedCatalog={originals}
        statusFor={(item) => {
          const id = servers?.[item.id]?.dbId;
          const status = id ? metadata?.originals[id] : undefined;
          if (status) {
            const { label, tone } = publicationLabels[status];
            return { label: localize(label), tone };
          }
        }}
        kinds={HUB_KINDS}
        review={
          reviewer
            ? {
                count: pending.data?.pages[0]?.pendingCount,
                content: <Review user={reviewer} />,
              }
            : undefined
        }
        loading={
          config.isLoading ||
          tools.isInitialLoading ||
          mcp.serversLoading ||
          mcp.mcpToolsLoading ||
          publication.isInitialLoading
        }
        retry={hasError ? retry : undefined}
        renderDetail={(item, close, trigger) => {
          const detail =
            item?.kind === 'mcp'
              ? (catalog.find((entry) => entry.kind === 'mcp' && entry.id === item.id) ?? item)
              : item;
          return <ItemDialog item={detail} mcp={mcp} onClose={close} trigger={trigger} />;
        }}
      />
    </main>
  );
}
