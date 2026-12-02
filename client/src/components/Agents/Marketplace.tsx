import { useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AgentSortOption } from 'librechat-data-provider';
import SortDropdown, { SORT_OPTIONS, DEFAULT_SORT_OPTION } from './SortDropdown';
import MarketplaceAdminSettings from './MarketplaceAdminSettings';
import { useGetAgentCategoriesQuery } from '~/data-provider';
import useDebounce from '~/hooks/Input/useDebounce';
import MineFilterToggle from './MineFilterToggle';
import CategoryTabs from './CategoryTabs';
import AgentGrid from './AgentGrid';

export default function AgentMarketplace({ search }: { search: string }) {
  const [params, setParams] = useSearchParams();
  const scroll = useRef<HTMLDivElement>(null);
  const query = useDebounce(search.trim(), 300);
  const sort =
    SORT_OPTIONS.find((option) => option.value === params.get('sort'))?.value ??
    DEFAULT_SORT_OPTION;
  const mine = params.get('mine') === '1';
  const category = params.get('category');
  const categories = useGetAgentCategoriesQuery({ staleTime: 15 * 60 * 1000 });
  const promoted = categories.data?.some((item) => item.value === 'promoted');
  const active = category || (promoted && !mine ? 'promoted' : 'all');

  const selectCategory = (value: string) => {
    if (active === value) return;
    const next = new URLSearchParams(params);
    next.set('category', value);
    if (value === 'promoted') next.delete('mine');
    setParams(next);
  };

  const selectSort = (value: AgentSortOption) => {
    const next = new URLSearchParams(params);
    if (value === DEFAULT_SORT_OPTION) next.delete('sort');
    else next.set('sort', value);
    setParams(next);
  };

  const selectMine = (enabled: boolean) => {
    const next = new URLSearchParams(params);
    if (enabled) next.set('mine', '1');
    else next.delete('mine');
    if ((enabled && active === 'promoted') || (!enabled && !category && active === 'all')) {
      next.set('category', 'all');
    }
    setParams(next);
  };

  return (
    <>
      <div className="border-border-light flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-3 pb-3">
        <div className="min-w-0 flex-1 basis-full lg:basis-0">
          <CategoryTabs
            categories={categories.data ?? []}
            activeTab={active}
            isLoading={categories.isLoading}
            onChange={selectCategory}
          />
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-1.5">
          <MineFilterToggle checked={mine} onCheckedChange={selectMine} />
          <SortDropdown value={sort} onChange={selectSort} />
          <MarketplaceAdminSettings />
        </div>
      </div>
      <div
        ref={scroll}
        className="min-h-0 flex-1 scrollbar-gutter-stable overflow-x-hidden overflow-y-auto p-3"
      >
        <AgentGrid
          category={active}
          searchQuery={query}
          scrollElementRef={scroll}
          sort={sort}
          mine={mine ? 1 : 0}
        />
      </div>
    </>
  );
}
