import { useRef } from 'react';
import { X } from 'lucide-react';
import { Button, FilterInput } from '@librechat/client';
import { useLocalize } from '~/hooks';

/**
 * Props for the SearchBar component
 */
interface SearchBarProps {
  /** Current search query value */
  value: string;
  /** Callback fired when the search query changes */
  onSearch: (query: string) => void;
  label?: string;
  /**
   * Additional CSS classes for the wrapper. The component carries no width cap of
   * its own, so the caller owns sizing (e.g. `max-w-[420px]` in a toolbar row).
   */
  className?: string;
}

/**
 * Catalog search with a clear action that returns focus to the input.
 */
export default function SearchBar({ value, onSearch, label, className = '' }: SearchBarProps) {
  const localize = useLocalize();
  const inputRef = useRef<HTMLInputElement>(null);
  const clear = () => {
    onSearch('');
    inputRef.current?.focus();
  };

  return (
    <div className={`relative w-full ${className}`} role="search">
      <FilterInput
        inputId="agent-search"
        label={label ?? localize('com_agents_search_aria')}
        type="text"
        ref={inputRef}
        value={value}
        onChange={(event) => onSearch(event.target.value)}
        className="focus-visible:ring-text-primary pe-10 focus-visible:ring-2 focus-visible:ring-inset"
        aria-describedby={label == null ? 'search-instructions search-results-count' : undefined}
        autoComplete="off"
        spellCheck="false"
      />

      {label == null && (
        <div id="search-instructions" className="sr-only">
          {localize('com_agents_search_instructions')}
        </div>
      )}
      {value && (
        <Button
          variant="quiet"
          size="icon-sm"
          type="button"
          onClick={clear}
          className="absolute end-0.5 top-1/2 -translate-y-1/2 rounded-md transition-none"
          aria-label={localize('com_agents_clear_search')}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
