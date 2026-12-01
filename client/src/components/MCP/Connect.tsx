import { Button, Spinner } from '@librechat/client';
import type { TranslationKeys } from '~/hooks/useLocalize';
import type { Tone } from '~/components/CapabilityHub/Pill';
import { getMCPDisplayStatus, getMCPStatusColor, getMCPStatusLabelKey } from './mcpServerUtils';
import { useMCPServerManager } from '~/hooks/MCP/useMCPServerManager';
import Pill from '~/components/CapabilityHub/Pill';
import MCPConfigDialog from './MCPConfigDialog';
import { useLocalize } from '~/hooks';

const tones: Record<string, Tone> = {
  'bg-status-success': 'success',
  'bg-status-info': 'info',
  'bg-status-warning': 'warning',
  'bg-status-error': 'error',
};

/**
 * Connection state as a labelled pill, with the one action that moves it forward. `quiet`
 * hides the action once the capability already works, where a "Connect" button would only
 * invite a redundant reconnect.
 */
export default function Connect({
  server,
  label,
  quiet = false,
}: {
  server: string;
  label: TranslationKeys;
  quiet?: boolean;
}) {
  const localize = useLocalize();
  const manager = useMCPServerManager();
  const status = manager.getServerStatusIconProps(server);
  const dialog = manager.getConfigDialogProps();
  const initializing = status?.isInitializing ?? false;
  const busy = initializing || status?.view?.state === 'connecting';
  const display = getMCPDisplayStatus(status?.serverStatus, status?.view);
  const key = getMCPStatusLabelKey(display, initializing, status?.view);
  const message = key === 'com_nav_mcp_status_connecting' ? 'com_ui_hub_status_connecting' : key;
  const tone = tones[getMCPStatusColor(display, initializing)] ?? 'neutral';
  const ready = status?.view?.canUse === true || display?.connectionState === 'connected';
  const action = status?.canCancel ? 'com_ui_cancel' : label;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {message && (
        <Pill tone={tone} role="status">
          {localize(message, { 0: server })}
        </Pill>
      )}
      {!(quiet && ready && !status?.canCancel) && (
        <Button
          type="button"
          variant={ready || status?.canCancel ? 'outline' : 'default'}
          disabled={busy && !status?.canCancel}
          onClick={(event) => {
            if (status?.canCancel) {
              status.onCancel(event);
            } else if (status?.hasCustomUserVars && !status.view?.canUse) {
              status.onConfigClick(event);
            } else {
              void manager.initializeServer(server);
            }
          }}
        >
          {busy && !status?.canCancel && <Spinner className="size-4" aria-hidden="true" />}
          {localize(action)}
        </Button>
      )}
      {dialog && <MCPConfigDialog {...dialog} />}
    </div>
  );
}
