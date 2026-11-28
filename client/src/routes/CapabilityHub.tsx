import { useEffect } from 'react';
import { EModelEndpoint } from 'librechat-data-provider';
import type { AgentItemKind } from '~/components/SidePanel/Agents/Tools/items/types';
import { activateCatalog, useAuthContext, useGetAgentsConfig, useLocalize } from '~/hooks';
import ItemDialog from '~/components/SidePanel/Agents/Tools/ItemDialog/ItemDialog';
import { useToolCatalog } from '~/components/SidePanel/Agents/Tools/hooks';
import Marketplace from '~/components/SidePanel/Agents/Tools/Marketplace';
import { useMcpCatalog } from '~/hooks/MCP/useMcpCatalog';
import { useAvailableToolsQuery } from '~/data-provider';

const HUB_KINDS: readonly AgentItemKind[] = ['mcp', 'action'];

export default function CapabilityHub() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const config = useGetAgentsConfig();
  const tools = useAvailableToolsQuery(EModelEndpoint.agents);
  const mcp = useMcpCatalog(true);
  const catalog = useToolCatalog({
    agentsConfig: config.agentsConfig,
    regularTools: tools.data,
    mcpServersMap: mcp.mcpServersMap,
    currentUserId: user?.id,
  });

  useEffect(() => {
    activateCatalog('mcpServers');
    activateCatalog('mcpTools');
  }, []);

  const hasError = config.isError || tools.isError || mcp.serversError || mcp.toolsError;
  const retry = () => {
    if (config.isError) void config.refetch();
    if (tools.isError) void tools.refetch();
    if (mcp.serversError) void mcp.refetchServers();
    if (mcp.toolsError) void mcp.refetchTools();
  };

  return (
    <main className="bg-surface-canvas flex h-full min-h-0 flex-col">
      <h1 className="sr-only">{localize('com_ui_capability_hub')}</h1>
      <Marketplace
        catalog={catalog}
        kinds={HUB_KINDS}
        loading={
          config.isLoading || tools.isInitialLoading || mcp.serversLoading || mcp.mcpToolsLoading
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
