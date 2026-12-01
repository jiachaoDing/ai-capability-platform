import { useMemo } from 'react';
import type { TPlugin } from 'librechat-data-provider';
import type { MCPServerInfo } from '~/common';
import { isMCPServerReadyForAgent } from '~/components/MCP/mcpServerUtils';
import { useMCPServerManager } from './useMCPServerManager';
import { useCatalogReady } from '../useCatalogWarmup';
import { useMCPToolsQuery } from '~/data-provider';
import { useMCPRefresh } from './useMCPRefresh';
import useLocalize from '../useLocalize';

export function useMcpCatalog(observeToolAuthorization: boolean) {
  const localize = useLocalize();
  const {
    availableMCPServers,
    isLoading,
    serversLoading,
    serversError,
    refetchServers,
    availableMCPServersMap,
    connectionStatus,
    connectionViews,
  } = useMCPServerManager({ observeToolAuthorization });
  /** The tools query keeps its own warmup gate: the servers list resolving
   * alone must not pull the heavier tools request ahead of its stagger. */
  const mcpToolsReady = useCatalogReady('mcpTools');
  const toolsEnabled =
    mcpToolsReady && observeToolAuthorization && !isLoading && availableMCPServers.length > 0;
  useMCPRefresh({ enabled: toolsEnabled, tools: true });
  const {
    data: mcpData,
    isFetching: mcpToolsFetching,
    isError,
    refetch: refetchTools,
  } = useMCPToolsQuery({ enabled: toolsEnabled });
  /** Tools are still arriving when the query is in flight and nothing is cached
   * yet (e.g., right after a hard refresh). Lets the MCP dialog show a skeleton. */
  const mcpToolsLoading = mcpToolsFetching && mcpData == null;

  const mcpServerNames = useMemo(
    () => availableMCPServers.map((s) => s.serverName),
    [availableMCPServers],
  );

  const mcpServersMap = useMemo(() => {
    const configuredServers = new Set(mcpServerNames);
    const serversMap = new Map<string, MCPServerInfo>();

    if (mcpData?.servers) {
      for (const [serverName, serverData] of Object.entries(mcpData.servers)) {
        // Get title and description from config with fallbacks
        const serverConfig = availableMCPServersMap?.[serverName];
        const serverStatus = connectionStatus?.[serverName];
        const displayName = serverConfig?.title || serverName;
        const displayDescription =
          serverConfig?.description || `${localize('com_ui_tool_collection_prefix')} ${serverName}`;

        const metadata = {
          name: displayName,
          pluginKey: serverName,
          description: displayDescription,
          icon: serverData.icon || '',
          authConfig: serverData.authConfig,
          authenticated: serverData.authenticated,
        } as TPlugin;

        const tools = serverData.tools.map((tool) => ({
          tool_id: tool.pluginKey,
          metadata: {
            ...tool,
            icon: serverData.icon,
            authConfig: serverData.authConfig,
            authenticated: serverData.authenticated,
          } as TPlugin,
        }));

        serversMap.set(serverName, {
          serverName,
          author: serverConfig?.author,
          tools,
          isConfigured: configuredServers.has(serverName),
          isConnected: serverStatus?.connectionState === 'connected',
          isReadyForAgent: isMCPServerReadyForAgent(
            serverStatus,
            serverConfig?.requestScoped === true,
            Object.keys(serverConfig?.customUserVars ?? {}).length > 0,
            connectionViews?.[serverName],
          ),
          requestScoped: serverConfig?.requestScoped,
          metadata,
          consumeOnly: serverConfig?.consumeOnly,
        });
      }
    }

    // Add configured servers that don't have tools yet
    for (const mcpServerName of mcpServerNames) {
      if (serversMap.has(mcpServerName)) {
        continue;
      }
      // Get title and description from config with fallbacks
      const serverConfig = availableMCPServersMap?.[mcpServerName];
      const serverStatus = connectionStatus?.[mcpServerName];
      const displayName = serverConfig?.title || mcpServerName;
      const displayDescription =
        serverConfig?.description ||
        `${localize('com_ui_tool_collection_prefix')} ${mcpServerName}`;

      const metadata = {
        icon: serverConfig?.iconPath || '',
        name: displayName,
        pluginKey: mcpServerName,
        description: displayDescription,
      } as TPlugin;

      serversMap.set(mcpServerName, {
        tools: [],
        metadata,
        isConfigured: true,
        serverName: mcpServerName,
        author: serverConfig?.author,
        isConnected: serverStatus?.connectionState === 'connected',
        isReadyForAgent: isMCPServerReadyForAgent(
          serverStatus,
          serverConfig?.requestScoped === true,
          Object.keys(serverConfig?.customUserVars ?? {}).length > 0,
          connectionViews?.[mcpServerName],
        ),
        requestScoped: serverConfig?.requestScoped,
        consumeOnly: serverConfig?.consumeOnly,
      });
    }

    return serversMap;
  }, [
    mcpData,
    localize,
    mcpServerNames,
    connectionStatus,
    connectionViews,
    availableMCPServersMap,
  ]);

  return {
    availableMCPServers,
    availableMCPServersMap,
    mcpServersMap,
    connectionViews,
    mcpToolsLoading,
    serversLoading,
    serversError,
    refetchServers,
    toolsError: toolsEnabled && isError,
    refetchTools,
  };
}
