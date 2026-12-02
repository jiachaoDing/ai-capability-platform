import { useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Button, OGDialog, Spinner } from '@librechat/client';
import { dataService, QueryKeys } from 'librechat-data-provider';
import type { Agent } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { ItemFilter } from '~/components/SidePanel/Agents/Tools/items/types';
import { useMarketplaceAgentResults } from '~/components/Agents/results';
import AgentDetailContent from '~/components/Agents/AgentDetailContent';
import { isAgentUnavailableError } from '~/components/Agents/access';
import { getPlainDescription } from '~/components/ui/Description';
import { useGetAgentByIdQuery } from '~/data-provider/Agents';
import { retryTransientQuery } from '~/data-provider/retry';
import useDebounce from '~/hooks/Input/useDebounce';
import { useFavorites, useLocalize } from '~/hooks';
import { cn, renderAgentAvatar } from '~/utils';
import { CardFrame, cardTarget } from './Card';

export default function Agents({
  view,
  search,
  catalog,
}: {
  view: NonNullable<ItemFilter['view']>;
  search: string;
  catalog: (cards?: ReactNode, hideEmpty?: boolean) => ReactNode;
}) {
  const localize = useLocalize();
  const term = search.trim();
  const debounced = useDebounce(term, 300);
  const favorites = useFavorites();
  const pinned = view === 'favorites';
  const {
    params,
    query,
    agents: listed,
  } = useMarketplaceAgentResults({
    search: debounced,
    mine: view === 'mine' ? 1 : 0,
    enabled: !pinned,
  });
  const ids = new Set<string>();
  if (pinned) {
    for (const { agentId } of favorites.favorites) {
      if (agentId) ids.add(agentId);
    }
  }
  const pins = useQueries({
    queries: Array.from(ids, (id) => ({
      queryKey: [QueryKeys.agent, id],
      queryFn: () => dataService.getAgentById({ agent_id: id }),
      staleTime: 5000,
      retry: retryTransientQuery,
    })),
  });
  const pinErrors = pins.filter((pin) => pin.isError && !isAgentUnavailableError(pin.error));
  const pending = pinned
    ? favorites.isLoading || pins.some((pin) => pin.isLoading)
    : term !== debounced || query.isInitialLoading || query.isPreviousData;
  const failed = pinned
    ? favorites.isError || pinErrors.length > 0
    : term === debounced && query.isError;
  const market = term === debounced ? listed : [];
  const agents = pinned
    ? pins.flatMap((pin) =>
        pin.data && !isAgentUnavailableError(pin.error) && matches(pin.data, term)
          ? [pin.data]
          : [],
      )
    : market;
  const nextPage = useRef<{ params: typeof params; updatedAt: number } | null>(null);
  const loadMore = () => {
    nextPage.current = { params, updatedAt: query.dataUpdatedAt };
    void query.fetchNextPage({ cancelRefetch: false });
  };
  const retry = () => {
    if (pinned) {
      if (favorites.isError) void favorites.refetch();
      for (const pin of pinErrors) void pin.refetch({ cancelRefetch: false });
    } else if (
      query.hasNextPage &&
      nextPage.current?.params === params &&
      nextPage.current.updatedAt === query.dataUpdatedAt
    ) {
      loadMore();
    } else {
      void query.refetch({ cancelRefetch: false });
    }
  };

  const [selection, select] = useState<Agent | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const results = useRef<HTMLDivElement>(null);
  const cards = agents.map((agent) => {
    const name = agent.name?.trim() || localize('com_ui_agent');
    const owner = agent.owner_contact?.name?.trim();
    const type = localize('com_ui_hub_type_native_agent');
    const subtitle = owner ? `${type} · ${localize('com_ui_hub_by', { name: owner })}` : type;
    return (
      <li key={`agent:${agent.id}`}>
        <CardFrame
          name={name}
          icon={renderAgentAvatar(agent, { size: 'sm', showBorder: false })}
          title={
            <button
              type="button"
              className={cn('max-w-full truncate text-start', cardTarget)}
              aria-haspopup="dialog"
              onClick={(event) => {
                trigger.current = event.currentTarget;
                select(agent);
              }}
            >
              {name}
            </button>
          }
          subtitle={subtitle}
          description={getPlainDescription(agent.description).trim()}
          favorite={favorites.isFavoriteAgent(agent.id)}
          toggle={() => favorites.toggleFavoriteAgent(agent.id)}
          disabled={favorites.isUpdating || !favorites.isSuccess}
          pin
        />
      </li>
    );
  });

  return (
    <OGDialog
      open={selection != null}
      onOpenChange={(open) => {
        if (!open) {
          if (!trigger.current?.isConnected) trigger.current = results.current;
          select(null);
        }
      }}
      triggerRef={trigger}
    >
      <div
        ref={results}
        tabIndex={-1}
        className="focus-visible:ring-ring-primary focus-visible:ring-2"
      >
        {failed && (
          <div className="text-text-secondary mb-3 flex flex-wrap items-center gap-2 text-sm">
            <p role="alert">{localize('com_ui_hub_agent_load_error')}</p>
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              {localize('com_ui_retry')}
            </Button>
          </div>
        )}
        {pending && (
          <p role="status" className="text-text-secondary mb-3 flex items-center gap-2 text-sm">
            <Spinner className="size-4" aria-hidden="true" />
            {localize('com_agents_loading')}
          </p>
        )}
        {catalog(cards.length > 0 ? cards : undefined, pending || failed)}
        {!pinned && !pending && !failed && query.hasNextPage && (
          <Button
            type="button"
            variant="outline"
            className="mt-4"
            onClick={loadMore}
            disabled={query.isFetching}
          >
            {localize(query.isFetchingNextPage ? 'com_agents_loading' : 'com_ui_load_more')}
          </Button>
        )}
      </div>
      {selection && (
        <Preview agent={agents.find((agent) => agent.id === selection.id) ?? selection} />
      )}
    </OGDialog>
  );
}

function matches(agent: Agent, search: string) {
  const term = search.toLowerCase();
  return (
    !term ||
    agent.name?.toLowerCase().includes(term) ||
    agent.description?.toLowerCase().includes(term)
  );
}

function Preview({ agent }: { agent: Agent }) {
  const query = useGetAgentByIdQuery(agent.id, { staleTime: 0, refetchOnMount: 'always' });
  const unavailable = isAgentUnavailableError(query.error);
  return (
    <AgentDetailContent
      agent={query.data ? { ...agent, ...query.data } : agent}
      actionsUnavailable={unavailable}
      actionsDisabled={!query.isSuccess || !query.isFetchedAfterMount || query.isFetching}
      retryAccess={query.isError && !unavailable ? () => void query.refetch() : undefined}
    />
  );
}
