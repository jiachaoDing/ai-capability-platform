import { useState, useMemo, useCallback, useRef } from 'react';
import { Button, Input, Spinner, useMediaQuery } from '@librechat/client';
import type { ReactNode, RefObject } from 'react';
import type { AgentItem, AgentItemKind, ItemFilter, ItemStatus } from './items/types';
import type { MarketplaceKind } from './MarketplaceSidebar';
import MarketplaceSidebar, { MarketplaceFilterBar } from './MarketplaceSidebar';
import AddMcpServerDialog from './ItemDialog/AddMcpServerDialog';
import { useLocalize, useToolFavorites } from '~/hooks';
import SearchBar from '~/components/Agents/SearchBar';
import MarketplaceCatalog from './MarketplaceCatalog';
import { applyFilter } from './items/filtering';
import { cn } from '~/utils';

type View = NonNullable<ItemFilter['view']>;
export type MarketplaceSection = View | 'review';

interface Browse {
  section: MarketplaceSection;
  kind: MarketplaceKind;
  search: string;
  onBrowse: (section: MarketplaceSection, kind: MarketplaceKind) => void;
  onSearch: (search: string) => void;
}

interface Native {
  grid: ReactNode;
  renderMixed: (
    view: View,
    search: string,
    catalog: (cards?: ReactNode, hideEmpty?: boolean) => ReactNode,
  ) => ReactNode;
}

interface Props {
  catalog: AgentItem[];
  ownedCatalog?: AgentItem[];
  statusFor?: (item: AgentItem) => ItemStatus | undefined;
  kinds?: readonly AgentItemKind[];
  selectedIds?: Set<string>;
  onSelect?: (item: AgentItem, openDetail: (item: AgentItem) => void) => void;
  onCreateAction?: (trigger: HTMLButtonElement) => void;
  dialog?: boolean;
  loading?: boolean;
  retry?: () => void;
  review?: { count?: number; content: ReactNode };
  renderCard?: (item: AgentItem, favorite: boolean, toggle: () => void) => ReactNode;
  browse?: Browse;
  native?: Native;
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
  onCreateAction,
  dialog,
  loading,
  retry,
  review,
  renderCard,
  renderDetail,
  browse,
  native,
}: Props) {
  const localize = useLocalize();
  const { favoriteKeys, toggle: toggleFavorite } = useToolFavorites();
  const [localSection, setSection] = useState<MarketplaceSection>('marketplace');
  const section = browse?.section ?? localSection;
  const reviewing = review != null && section === 'review';
  const view = section === 'review' ? 'marketplace' : section;
  const [localKind, setKind] = useState<MarketplaceKind>('all');
  const kind = browse?.kind ?? localKind;
  const [localSearch, setSearch] = useState('');
  const search = browse?.search ?? localSearch;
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

  const handleCreateNew = (kind: 'mcp' | 'action', trigger: HTMLButtonElement) => {
    if (kind === 'mcp') {
      setAddMcpOpen(true);
      return;
    }
    onCreateAction?.(trigger);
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
        {
          search,
          kind: kind === 'agent' ? 'all' : kind,
          category: 'all',
          view: owned ? undefined : view,
        },
        { favoritedIds: favoriteKeys },
      ),
    [owned, items, search, kind, view, favoriteKeys],
  );
  const selectBrowse =
    browse?.onBrowse ??
    ((section, kind) => {
      setSection(section);
      setKind(kind);
    });
  const navigation = {
    activeView: view,
    activeKind: kind,
    onBrowse: selectBrowse,
    showAgents: native != null,
    counts,
    kinds,
    totalCount: items.length,
    onCreateNew: handleCreateNew,
    canCreateAction: onCreateAction != null,
    showRestrictedMcpCreate: !dialog,
    review: review && {
      active: reviewing,
      count: review.count,
      onClick: () => selectBrowse('review', 'all'),
    },
  };
  const renderCatalog = (additionalCards?: ReactNode, hideEmpty = false) => (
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
      additionalCards={additionalCards}
      hideEmpty={hideEmpty || loading || retry != null}
    />
  );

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
            <div
              role={browse ? undefined : 'search'}
              className={cn('flex items-center gap-2 px-4 py-3 md:py-4 md:ps-6', dialog && 'pe-12')}
            >
              {browse ? (
                <SearchBar
                  value={search}
                  onSearch={browse.onSearch}
                  label={localize('com_ui_tools_marketplace_search')}
                />
              ) : (
                <Input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={localize('com_ui_tools_marketplace_search')}
                  aria-label={localize('com_ui_tools_marketplace_search')}
                />
              )}
            </div>
          )}
          {!isDesktop && <MarketplaceFilterBar {...navigation} />}
          {kind === 'agent' && native && !reviewing ? (
            native.grid
          ) : (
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
                  {kind === 'all' && native
                    ? native.renderMixed(view, search, renderCatalog)
                    : renderCatalog()}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {renderDetail?.(detail, closeDetail, trigger)}
      <AddMcpServerDialog open={addMcpOpen} onOpenChange={setAddMcpOpen} />
    </>
  );
}
