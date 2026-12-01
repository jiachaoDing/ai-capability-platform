import { useInfiniteQuery } from '@tanstack/react-query';
import { dataService, QueryKeys } from 'librechat-data-provider';
import type { MCPReviewStatus } from 'librechat-data-provider';

export function useMCPReviews(user: string | undefined, status: MCPReviewStatus) {
  return useInfiniteQuery(
    [QueryKeys.mcpReviews, user, status],
    ({ pageParam }: { pageParam?: string }) => dataService.listMCPReviews(status, pageParam),
    {
      enabled: user != null,
      getNextPageParam: (page) => page.after ?? undefined,
      retry: false,
    },
  );
}
