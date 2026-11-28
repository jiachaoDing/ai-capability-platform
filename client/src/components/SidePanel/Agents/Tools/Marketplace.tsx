import { useState, useMemo, useCallback, useRef } from 'react';
import { Search } from 'lucide-react';
import { Button, Input, Spinner, useMediaQuery } from '@librechat/client';
import type { RefObject } from 'react';
import type { AgentItem, AgentItemKind, ItemFilter } from './items/types';
import MarketplaceSidebar, { MarketplaceFilterBar } from './MarketplaceSidebar';
import AddMcpServerDialog from './ItemDialog/AddMcpServerDialog';
import { useLocalize, useToolFavorites } from '~/hooks';
import MarketplaceCatalog from './MarketplaceCatalog';
import { applyFilter } from './items/filtering';
import { cn } from '~/utils';

type View = NonNullable<ItemFilter['view']>;
type Kind = AgentItemKind | 'all';

interface Props {
  catalog: AgentItem[];
  kinds?: readonly AgentItemKind[];
  selectedIds?: Set<string>;
  onSelect?: (item: AgentItem, openDetail: (item: AgentItem) => void) => void;
  createAction?: () => AgentItem | undefined;
  dialog?: boolean;
  loading?: boolean;
  retry?: () => void;
  renderDetail: (
    item: AgentItem | null,
    close: () => void,
    trigger: RefObject<HTMLElement>,
  ) => React.ReactNode;
}

export default function Marketplace({
  catalog,
  kinds,
  selectedIds,
  onSelect,
  createAction,
  dialog,
  loading,
  retry,
  renderDetail,
}: Props) {
  const localize = useLocalize();
  const { favoriteKeys, toggle: toggleFavorite } = useToolFavorites();
  const [view, setView] = useState<View>('marketplace');
  const [kind, setKind] = useState<Kind>('all');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<AgentItem | null>(null);
  const [addMcpOpen, setAddMcpOpen] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const isDesktop = useMediaQuery('(min-width: 768px)');

  const openDetail = useCallback((item: AgentItem) => {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDetail(item);
  }, []);
  const closeDetail = useCallback(() => setDetail(null), []);
  const select = useCallback(
    (item: AgentItem) => {
      if (onSelect) {
        onSelect(item, openDetail);
      } else {
        openDetail(item);
      }
    },
    [onSelect, openDetail],
  );

  const handleCreateNew = (kind: 'mcp' | 'action') => {
    if (kind === 'mcp') {
      setAddMcpOpen(true);
      return;
    }
    const item = createAction?.();
    if (item) {
      openDetail(item);
    }
  };

  const items = useMemo(
    () => (kinds ? catalog.filter((item) => kinds.includes(item.kind)) : catalog),
    [catalog, kinds],
  );
  const counts = useMemo(
    () => ({
      builtin: items.filter((i) => i.kind === 'builtin').length,
      tool: items.filter((i) => i.kind === 'tool').length,
      mcp: items.filter((i) => i.kind === 'mcp').length,
      skill: 0,
      action: items.filter((i) => i.kind === 'action').length,
    }),
    [items],
  );

  const filtered = useMemo(
    () =>
      applyFilter(items, { search, kind, category: 'all', view }, { favoritedIds: favoriteKeys }),
    [items, search, kind, view, favoriteKeys],
  );

  return (
    <>
      <div
        className={cn(
          'flex h-full min-h-0 min-w-0 flex-col md:flex-row',
          dialog && 'max-h-[100dvh] md:h-[88vh] md:max-h-[52.5rem]',
        )}
      >
        {isDesktop && (
          <MarketplaceSidebar
            activeView={view}
            activeKind={kind}
            onSelectView={setView}
            onSelectKind={setKind}
            counts={counts}
            kinds={kinds}
            totalCount={items.length}
            onCreateNew={handleCreateNew}
            canCreateAction={createAction != null}
          />
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <search
            className={cn('flex items-center gap-2 px-4 py-3 md:py-4 md:ps-6', dialog && 'pe-12')}
          >
            <div className="relative flex-1">
              <Search
                className="text-text-tertiary pointer-events-none absolute top-1/2 left-3 z-[1] size-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={localize('com_ui_tools_marketplace_search')}
                aria-label={localize('com_ui_tools_marketplace_search')}
                className="pl-9"
              />
            </div>
          </search>
          {!isDesktop && (
            <MarketplaceFilterBar
              activeView={view}
              activeKind={kind}
              onSelectView={setView}
              onSelectKind={setKind}
              counts={counts}
              kinds={kinds}
              totalCount={items.length}
              onCreateNew={handleCreateNew}
              canCreateAction={createAction != null}
            />
          )}
          <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
            {retry && (
              <div className="text-text-secondary mb-3 flex flex-wrap items-center gap-2 text-sm">
                <p role="alert">{localize('com_ui_tools_marketplace_load_error')}</p>
                <Button type="button" variant="outline" size="sm" onClick={retry}>
                  {localize('com_ui_retry')}
                </Button>
              </div>
            )}
            {loading && (
              <p role="status" className="text-text-secondary mb-3 flex items-center gap-2 text-sm">
                <Spinner className="size-4" aria-hidden="true" />
                {localize('com_ui_loading')}
              </p>
            )}
            {(filtered.length > 0 || (!loading && !retry)) && (
              <MarketplaceCatalog
                items={filtered}
                selectedIds={selectedIds}
                onToggle={select}
                onConfigure={openDetail}
                view={view}
                favoriteKeys={favoriteKeys}
                onToggleFavorite={toggleFavorite}
              />
            )}
          </div>
        </div>
      </div>
      {renderDetail(detail, closeDetail, trigger)}
      <AddMcpServerDialog open={addMcpOpen} onOpenChange={setAddMcpOpen} />
    </>
  );
}
