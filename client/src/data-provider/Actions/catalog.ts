import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dataService, MutationKeys, QueryKeys, SystemRoles } from 'librechat-data-provider';
import type { CatalogActionDecision, CatalogActionInput } from 'librechat-data-provider';
import { useAuthContext } from '~/hooks/AuthContext';

export function useActionCatalog(enabled = true) {
  const { user } = useAuthContext();
  return useQuery({
    queryKey: [QueryKeys.actionCatalog, user?.id],
    queryFn: dataService.listCatalogActions,
    enabled: enabled && Boolean(user?.id),
  });
}

export function useActionDetail(id?: string) {
  const { user } = useAuthContext();
  return useQuery({
    queryKey: [QueryKeys.actionCatalogDetail, user?.id, id],
    queryFn: () => dataService.getCatalogAction(id!),
    enabled: Boolean(user?.id && id),
    retry: false,
  });
}

export function useActionReviews() {
  const { user } = useAuthContext();
  return useQuery({
    queryKey: [QueryKeys.actionCatalogReviews, user?.id],
    queryFn: dataService.listCatalogActionReviews,
    enabled: Boolean(user?.id && user.role === SystemRoles.ADMIN),
  });
}

type Write =
  | { type: 'save'; data: CatalogActionInput; id?: string }
  | { type: 'submit'; id: string; version: number }
  | { type: 'withdraw'; id: string; review: string }
  | { type: 'unpublish'; id: string }
  | { type: 'decide'; id: string; review: string; decision: CatalogActionDecision }
  | { type: 'connect'; id: string; credential: { key: string; version: number } }
  | { type: 'disconnect'; id: string };

export function useActionWrite() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: [MutationKeys.actionCatalogWrite],
    cacheTime: 0,
    mutationFn: async (write: Write) => {
      switch (write.type) {
        case 'save':
          return dataService.saveCatalogAction(write.data, write.id);
        case 'submit':
          return dataService.submitCatalogAction(write.id, write.version);
        case 'withdraw':
          return dataService.withdrawCatalogAction(write.id, write.review);
        case 'unpublish':
          return dataService.unpublishCatalogAction(write.id);
        case 'decide':
          return dataService.decideCatalogAction(write.id, write.review, write.decision);
        case 'connect':
          return dataService.configureCatalogAction(write.id, write.credential);
        case 'disconnect':
          return dataService.configureCatalogAction(write.id);
      }
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: [QueryKeys.actionCatalog] }),
        client.invalidateQueries({ queryKey: [QueryKeys.actionCatalogDetail] }),
        client.invalidateQueries({ queryKey: [QueryKeys.actionCatalogReviews] }),
      ]),
  });
}
