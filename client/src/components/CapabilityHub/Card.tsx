import { Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import { IconButton, TooltipAnchor } from '@librechat/client';
import type { MCPPublicationStatus } from 'librechat-data-provider';
import type { AgentItem } from '~/components/SidePanel/Agents/Tools/items/types';
import { ItemIconView } from '~/components/SidePanel/Agents/Tools/ToolCard';
import { publication } from './status';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import Pill from './Pill';

export function Favorite({
  name,
  favorite,
  toggle,
  className,
}: {
  name: string;
  favorite: boolean;
  toggle: () => void;
  className?: string;
}) {
  const localize = useLocalize();
  const label = localize(favorite ? 'com_ui_unfavorite' : 'com_ui_favorite');
  return (
    <TooltipAnchor
      description={label}
      render={
        <IconButton
          label={`${label} · ${name}`}
          aria-pressed={favorite}
          size="sm"
          shape="square"
          onClick={toggle}
          className={cn(
            favorite ? 'text-series-4' : 'text-text-secondary hover:text-text-primary',
            className,
          )}
        >
          <Star className={cn('size-4', favorite && 'fill-current')} aria-hidden="true" />
        </IconButton>
      }
    />
  );
}

export default function Card({
  item,
  publisher,
  favorite,
  toggle,
  status,
}: {
  item: AgentItem;
  publisher: string;
  favorite: boolean;
  toggle: () => void;
  /** Publication state, shown only on capabilities the viewer made. */
  status?: MCPPublicationStatus;
}) {
  const localize = useLocalize();
  const href = `/capability-hub/mcp/${encodeURIComponent(item.id)}`;
  const state = status ? publication[status] : undefined;
  return (
    <article className="group border-border-light bg-surface-primary hover:border-border-medium relative flex h-full min-h-36 flex-col rounded-2xl border p-4 transition-colors hover:shadow-xs">
      <div className="flex items-start gap-3">
        <ItemIconView item={item} size="md" />
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 className="text-text-primary truncate text-sm font-semibold">
            {/* The stretched link makes the whole card the target while the star stays its own control. */}
            <Link
              to={href}
              className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring-primary"
            >
              {item.name}
            </Link>
          </h2>
          <p className="text-text-secondary truncate text-xs">
            {localize('com_ui_hub_by', { name: publisher })}
          </p>
        </div>
        <Favorite
          name={item.name}
          favorite={favorite}
          toggle={toggle}
          className={cn(
            'relative z-10 -me-1.5 -mt-1',
            !favorite &&
              'no-touch:opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100',
          )}
        />
      </div>
      <p
        className={cn(
          'mt-3 line-clamp-2 text-sm leading-relaxed break-words',
          item.description ? 'text-text-secondary' : 'text-text-tertiary italic',
        )}
      >
        {item.description || localize('com_ui_hub_no_description')}
      </p>
      {state && (
        <div className="mt-auto pt-3">
          <Pill tone={state.tone}>{localize(state.label)}</Pill>
        </div>
      )}
    </article>
  );
}
