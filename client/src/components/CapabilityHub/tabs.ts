/**
 * The Hub's underline tabs, applied to the shared `Tabs` primitive and to the review status
 * filter so both read as one navigation pattern. The indicator is a pseudo-element, so the
 * primitive's own corner and fill never show through and the row never changes height.
 */
export const tabList =
  'border-border-light flex h-auto w-full justify-start gap-6 overflow-x-auto rounded-none border-b bg-transparent p-0';

export const tabTrigger =
  'text-text-secondary hover:text-text-primary data-[state=active]:text-text-primary aria-pressed:text-text-primary relative -mb-px min-w-0 shrink-0 bg-transparent px-0.5 pt-1 pb-3 text-sm font-medium transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-transparent data-[state=active]:bg-transparent data-[state=active]:after:bg-text-primary aria-pressed:after:bg-text-primary';
