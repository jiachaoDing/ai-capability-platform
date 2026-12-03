import { Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import { IconButton, TooltipAnchor } from '@librechat/client';
import type { MCPPublicationStatus } from 'librechat-data-provider';
import type { ReactNode } from 'react';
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
  pin,
  disabled,
}: {
  name: string;
  favorite: boolean;
  toggle: () => void;
  className?: string;
  pin?: boolean;
  disabled?: boolean;
}) {
  const localize = useLocalize();
  const on = pin ? 'com_ui_unpin' : 'com_ui_unfavorite';
  const off = pin ? 'com_ui_pin' : 'com_ui_favorite';
  const label = localize(favorite ? on : off);
  return (
    <TooltipAnchor
      description={label}
      render={
        <IconButton
          label={`${label} · ${name}`}
          aria-pressed={favorite}
          disabled={disabled}
          size="sm"
          shape="square"
          onClick={toggle}
          className={className}
        >
          <Star
            className={cn('size-4', favorite && 'text-series-4 fill-current')}
            aria-hidden="true"
          />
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
  search,
}: {
  item: AgentItem;
  publisher: string;
  favorite: boolean;
  toggle: () => void;
  /** Publication state, shown only on capabilities the viewer made. */
  status?: MCPPublicationStatus;
  search?: string;
}) {
  const localize = useLocalize();
  const href = `/capability-hub/${item.kind === 'action' ? 'action' : 'mcp'}/${encodeURIComponent(item.id)}`;
  const state = status ? publication[status] : undefined;
  return (
    <CardFrame
      icon={<ItemIconView item={item} size="md" />}
      title={
        <Link to={{ pathname: href, search }} className={cardTarget}>
          {item.name}
        </Link>
      }
      subtitle={localize('com_ui_hub_by', { name: publisher })}
      description={item.description}
      name={item.name}
      favorite={favorite}
      toggle={item.kind === 'action' ? undefined : toggle}
      footer={state && <Pill tone={state.tone}>{localize(state.label)}</Pill>}
    />
  );
}

export const cardTarget =
  'after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring-primary';

export function CardFrame({
  icon,
  title,
  subtitle,
  description,
  name,
  favorite,
  toggle,
  footer,
  pin,
  disabled,
}: {
  icon: ReactNode;
  title: ReactNode;
  subtitle: string;
  description: string;
  name: string;
  favorite: boolean;
  toggle?: () => void;
  footer?: ReactNode;
  pin?: boolean;
  disabled?: boolean;
}) {
  const localize = useLocalize();
  return (
    <article className="group border-border-light bg-surface-primary hover:border-border-medium relative flex h-full min-h-36 flex-col rounded-2xl border p-4 transition-colors hover:shadow-xs">
      <div className="flex items-start gap-3">
        {icon}
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 className="text-text-primary truncate text-sm font-semibold">{title}</h2>
          <p className="text-text-secondary truncate text-xs">{subtitle}</p>
        </div>
        {toggle && (
          <div
            className={cn(
              'relative z-10 -me-1.5 -mt-1',
              !favorite &&
                'no-touch:opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
            )}
          >
            <Favorite
              name={name}
              favorite={favorite}
              toggle={toggle}
              pin={pin}
              disabled={disabled}
            />
          </div>
        )}
      </div>
      <p
        className={cn(
          'mt-3 line-clamp-2 text-sm leading-relaxed break-words',
          description ? 'text-text-secondary' : 'text-text-tertiary italic',
        )}
      >
        {description || localize('com_ui_hub_no_description')}
      </p>
      {footer && <div className="mt-auto pt-3">{footer}</div>}
    </article>
  );
}
