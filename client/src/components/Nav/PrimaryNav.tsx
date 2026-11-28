import { Button } from '@librechat/client';
import { NavLink, useMatch, useLocation } from 'react-router-dom';
import useLocalize from '~/hooks/useLocalize';

const label =
  'group-aria-[current=page]:text-text-primary group-aria-[current=page]:underline decoration-2 underline-offset-4';

export default function PrimaryNav({ inert }: { inert: boolean }) {
  const localize = useLocalize();
  const location = useLocation();
  const chat = useMatch('/c/:conversationId?');

  return (
    <nav
      aria-label={localize('com_nav_primary')}
      className="border-border-light bg-surface-canvas flex shrink-0 flex-wrap items-center justify-center gap-1 border-b px-2 py-1"
      inert={inert ? '' : undefined}
    >
      <Button asChild variant="nav" className="group">
        <NavLink to="/capability-hub" end>
          <span className={label}>{localize('com_ui_capability_hub')}</span>
        </NavLink>
      </Button>
      <Button asChild variant="nav" className="group">
        <NavLink to={chat ? location : '/c/new'} end>
          <span className={label}>{localize('com_ui_chat')}</span>
        </NavLink>
      </Button>
    </nav>
  );
}
