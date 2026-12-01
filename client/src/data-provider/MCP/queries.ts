import { QueryKeys, dataService } from 'librechat-data-provider';
import { useQuery, UseQueryOptions, QueryObserverResult } from '@tanstack/react-query';
import type * as t from 'librechat-data-provider';

export function useMCPPublicationCatalog(
  user: Pick<t.TUser, 'id' | 'tenantId'> | undefined,
  enabled: boolean,
) {
  return useQuery(
    [QueryKeys.mcpPublicationCatalog, user?.id, user?.tenantId],
    dataService.getMCPPublicationCatalog,
    {
      enabled: user?.id != null && enabled,
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
  );
}

/**
 * Hook for fetching all accessible MCP servers with permission metadata
 */
export const useMCPServersQuery = <TData = t.MCPServersListResponse>(
  config?: UseQueryOptions<t.MCPServersListResponse, unknown, TData>,
): QueryObserverResult<TData> => {
  return useQuery<t.MCPServersListResponse, unknown, TData>(
    [QueryKeys.mcpServers],
    () => dataService.getMCPServers(),
    {
      staleTime: 30 * 1000, // 30 seconds — short enough to pick up servers that finish initializing after first load
      refetchOnWindowFocus: true,
      refetchOnReconnect: false,
      refetchOnMount: true,
      retry: false,
      ...config,
    },
  );
};

/**
 * Hook for fetching MCP-specific tools
 * @param config - React Query configuration
 * @returns MCP servers with their tools
 */
export const useMCPToolsQuery = <TData = t.MCPServersResponse>(
  config?: UseQueryOptions<t.MCPServersResponse, unknown, TData>,
): QueryObserverResult<TData> => {
  return useQuery<t.MCPServersResponse, unknown, TData>(
    [QueryKeys.mcpTools],
    () => dataService.getMCPTools(),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 5 * 60 * 1000,
      refetchInterval: false,
      refetchIntervalInBackground: false,
      ...config,
    },
  );
};

export function useMCPToolSchemas(server: string, user?: Pick<t.TUser, 'id' | 'tenantId'> | null) {
  return useQuery(
    [QueryKeys.mcpTools, 'schemas', user?.id, user?.tenantId, server],
    async () => (await dataService.getMCPTools(server)).servers[server] ?? null,
    { enabled: !!user?.id, retry: false },
  );
}
