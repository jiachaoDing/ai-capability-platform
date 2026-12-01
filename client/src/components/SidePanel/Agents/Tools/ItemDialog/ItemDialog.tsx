import { useCallback, useRef, useState } from 'react';
import { OGDialog, OGDialogContent } from '@librechat/client';
import type { ReactNode, RefObject } from 'react';
import type { McpCatalog } from './sections/McpSection';
import type { AgentItem } from '../items/types';
import { AgentPickerPortalContext } from '../../Advanced/AgentList';
import ItemDialogBody, { CatalogItemBody } from './ItemDialogBody';
import ItemDialogHeader from './ItemDialogHeader';
import { cn } from '~/utils';

interface Props {
  item: AgentItem | null;
  onClose: () => void;
  trigger?: RefObject<HTMLElement>;
}

type Context =
  | { agentId: string; mcp?: never; renderBody?: never }
  | { mcp: McpCatalog; agentId?: never; renderBody?: never }
  | { renderBody: () => ReactNode; mcp?: never; agentId?: never };

export default function ItemDialog({
  item,
  agentId,
  mcp,
  renderBody,
  onClose,
  trigger,
}: Props & Context) {
  const [portalElement, setPortalElement] = useState<HTMLDivElement | null>(null);
  const isOrchestration =
    agentId != null &&
    item?.kind === 'builtin' &&
    (item.id === 'subagents' || item.id === 'handoffs');
  const isAction = item?.kind === 'action';
  const contentRef = useRef<HTMLDivElement | null>(null);
  const setContent = useCallback((node: HTMLDivElement | null) => {
    contentRef.current = node;
    setPortalElement(node);
  }, []);

  /** Without this, Radix focuses the first focusable element, which for orchestration items is
   *  the info hover card trigger, so the card opens on focus as soon as the dialog does. */
  const handleOpenAutoFocus = (event: Event) => {
    event.preventDefault();
    contentRef.current?.focus();
  };
  let body: ReactNode;
  if (item && renderBody) {
    body = renderBody();
  } else if (item && mcp) {
    body = <CatalogItemBody item={item} mcp={mcp} />;
  } else if (item && agentId != null) {
    body = <ItemDialogBody item={item} agentId={agentId} onClose={onClose} />;
  }
  return (
    <OGDialog open={item !== null} onOpenChange={(next) => !next && onClose()}>
      <OGDialogContent
        ref={setContent}
        tabIndex={-1}
        focusOutline="hidden"
        onOpenAutoFocus={handleOpenAutoFocus}
        onCloseAutoFocus={
          trigger
            ? (event) => {
                if (trigger.current?.isConnected) {
                  event.preventDefault();
                  trigger.current.focus();
                }
              }
            : undefined
        }
        className={cn(
          'w-11/12 gap-0 p-0 md:max-h-[85dvh]',
          isOrchestration ? 'overflow-visible' : 'overflow-hidden',
          isAction ? 'max-w-5xl' : 'max-w-[35rem]',
        )}
        data-testid="item-dialog"
      >
        {item && (
          <div className="flex max-h-[85dvh] min-w-0 flex-col">
            <ItemDialogHeader item={item} />
            <div
              className={cn(
                'px-6 pt-2 pb-6',
                isAction
                  ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
                  : 'flex-1 overflow-y-auto',
              )}
            >
              <AgentPickerPortalContext.Provider value={portalElement}>
                {body}
              </AgentPickerPortalContext.Provider>
            </div>
          </div>
        )}
      </OGDialogContent>
    </OGDialog>
  );
}
