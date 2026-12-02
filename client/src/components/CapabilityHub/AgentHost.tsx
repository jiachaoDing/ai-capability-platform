import { useMemo } from 'react';
import { Constants } from 'librechat-data-provider';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { MarketplaceHost } from '~/components/Agents/MarketplaceContext';
import { MarketplaceProvider } from '~/components/Agents/MarketplaceContext';
import { clearMessagesCache } from '~/utils/messages';
import store from '~/store';

export default function AgentHost({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const clearConversations = store.useClearConvoState();
  const host = useMemo<MarketplaceHost>(
    () => ({
      resetNewConversation: () => {
        clearConversations(true);
        clearMessagesCache(client, Constants.NEW_CONVO);
      },
    }),
    [clearConversations, client],
  );

  return <MarketplaceProvider host={host}>{children}</MarketplaceProvider>;
}
