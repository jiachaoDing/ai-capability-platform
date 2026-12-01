import { useState, useMemo, useCallback, useRef } from 'react';
import { Button, Input, Spinner, useMediaQuery } from '@librechat/client';
import type { ReactNode, RefObject } from 'react';
import type { AgentItem, AgentItemKind, ItemFilter, ItemStatus } from './items/types';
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
  ownedCatalog?: AgentItem[];
  statusFor?: (item: AgentItem) => ItemStatus | undefined;
  kinds?: readonly AgentItemKind[];
  selectedIds?: Set<string>;
  onSelect?: (item: AgentItem, openDetail: (item: AgentItem) => void) => void;
  createAction?: () => AgentItem | undefined;
  dialog?: boolean;
  loading?: boolean;
  retry?: () => void;
  review?: { count?: number; content: ReactNode };
  renderCard?: (item: AgentItem, favorite: boolean, toggle: () => void) => ReactNode;
  renderDetail?: (
    item: AgentItem | null,
    close: () => void,
    trigger: RefObject<HTMLElement>,
  ) => React.ReactNode;
}

export default function Marketplace({
  catalog,
  ownedCatalog,
  statusFor,
  kinds,
  selectedIds,
  onSelect,
  createAction,
  dialog,
  loading,
  retry,
  review,
  renderCard,
  renderDetail,
}: Props) {
  const localize = useLocalize();
  const { favoriteKeys, toggle: toggleFavorite } = useToolFavorites();
  const [section, setSection] = useState<View | 'review'>('marketplace');
  const reviewing = review != null && section === 'review';
  const view = section === 'review' ? 'marketplace' : section;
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

  const owned = view === 'mine' ? ownedCatalog : undefined;
  const filtered = useMemo(
    () =>
      applyFilter(
        owned ?? items,
        { search, kind, category: 'all', view: owned ? undefined : view },
        { favoritedIds: favoriteKeys },
      ),
    [owned, items, search, kind, view, favoriteKeys],
  );
  const navigation = {
    activeView: view,
    activeKind: kind,
    onSelectView: setSection,
    onSelectKind: setKind,
    counts,
    kinds,
    totalCount: items.length,
    onCreateNew: handleCreateNew,
    canCreateAction: createAction != null,
    review: review && {
      active: reviewing,
      count: review.count,
      onClick: () => setSection('review'),
    },
  };

  return (
    <>
      <div
        className={cn(
          'flex h-full min-h-0 min-w-0 flex-col md:flex-row',
          dialog && 'max-h-[100dvh] md:h-[88vh] md:max-h-[52.5rem]',
        )}
      >
        {isDesktop && <MarketplaceSidebar {...navigation} />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!reviewing && (
            <search
              className={cn('flex items-center gap-2 px-4 py-3 md:py-4 md:ps-6', dialog && 'pe-12')}
            >
              <Input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={localize('com_ui_tools_marketplace_search')}
                aria-label={localize('com_ui_tools_marketplace_search')}
              />
            </search>
          )}
          {!isDesktop && <MarketplaceFilterBar {...navigation} />}
          <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
            {reviewing ? (
              review.content
            ) : (
              <>
                {retry && (
                  <div className="text-text-secondary mb-3 flex flex-wrap items-center gap-2 text-sm">
                    <p role="alert">{localize('com_ui_tools_marketplace_load_error')}</p>
                    <Button type="button" variant="outline" size="sm" onClick={retry}>
                      {localize('com_ui_retry')}
                    </Button>
                  </div>
                )}
                {loading && (
                  <p
                    role="status"
                    className="text-text-secondary mb-3 flex items-center gap-2 text-sm"
                  >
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
                    statusFor={statusFor}
                    renderCard={renderCard}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {renderDetail?.(detail, closeDetail, trigger)}
      <AddMcpServerDialog open={addMcpOpen} onOpenChange={setAddMcpOpen} />
    </>
  );
}
