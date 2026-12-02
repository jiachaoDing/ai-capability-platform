import { useMemo } from 'react';
import { PermissionBits } from 'librechat-data-provider';
import type { Agent, AgentListParams, AgentSortOption } from 'librechat-data-provider';
import { useMarketplaceAgentsInfiniteQuery } from '~/data-provider/Agents';
import { DEFAULT_SORT_OPTION } from './SortDropdown';

export function useMarketplaceAgentResults({
  category = 'all',
  search,
  sort = DEFAULT_SORT_OPTION,
  mine,
  enabled = true,
}: {
  category?: string;
  search: string;
  sort?: AgentSortOption;
  mine?: 0 | 1;
  enabled?: boolean;
}) {
  const params = useMemo<AgentListParams>(() => {
    const params: AgentListParams = { requiredPermission: PermissionBits.VIEW, limit: 32, sort };
    if (search) params.search = search;
    if (category === 'promoted' && !search) params.promoted = 1;
    if (category !== 'all' && category !== 'promoted') params.category = category;
    if (mine === 1) params.mine = 1;
    return params;
  }, [category, search, sort, mine]);
  const query = useMarketplaceAgentsInfiniteQuery(params, { enabled });
  const { data, isPreviousData } = query;
  const agents = useMemo(() => {
    if (isPreviousData || !data) return [];
    const seen = new Map<string, Agent>();
    for (const page of data.pages) {
      for (const agent of page.data ?? []) {
        if (!seen.has(agent.id)) seen.set(agent.id, agent);
      }
    }
    return Array.from(seen.values());
  }, [data, isPreviousData]);

  return { params, query, agents };
}
