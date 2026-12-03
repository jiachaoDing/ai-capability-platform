import { useMemo, useCallback } from 'react';
import { useFormContext } from 'react-hook-form';
import { OGDialog, OGDialogTitle, OGDialogContent, OGDialogDescription } from '@librechat/client';
import {
  AgentCapabilities,
  removeCodeExecutionCaller,
  setCatalogActionTools,
} from 'librechat-data-provider';
import type { CapabilityFileCounts } from './items/capabilities';
import type { AgentItem } from './items/types';
import type { AgentForm } from '~/common';
import {
  itemKey,
  mcpAllToken,
  mcpServerToken,
  matchesMcpServer,
  mcpServerIds,
} from './items/selectors';
import { useAgentFileEntries, useAgentItems, useUninstallToolCredentials } from './hooks';
import { setSubagentsEnabled, removeHandoffs } from './items/orchestration';
import { requiresFileManagerRemoval } from './items/capabilities';
import { computeToggleAction } from './items/mutations';
import ItemDialog from './ItemDialog/ItemDialog';
import Marketplace from './Marketplace';
import { useLocalize } from '~/hooks';

interface ToolsMarketplaceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentId: string;
}

export default function ToolsMarketplaceDialog({
  open,
  onOpenChange,
  agentId,
}: ToolsMarketplaceDialogProps) {
  const localize = useLocalize();
  const { getValues, setValue } = useFormContext<AgentForm>();
  const uninstallToolCredentials = useUninstallToolCredentials();

  /** Skills are excluded here — they have their own picker (`SkillsDialog`). */
  const { catalog, selected: selectedItems } = useAgentItems({ agentId });

  const selectedIds = useMemo(() => new Set(selectedItems.map(itemKey)), [selectedItems]);
  const { knowledgeFiles, codeFiles } = useAgentFileEntries();
  const fileCounts: CapabilityFileCounts = useMemo(
    () => ({ knowledge_files: knowledgeFiles.length, code_files: codeFiles.length }),
    [knowledgeFiles, codeFiles],
  );

  const handleToggle = useCallback(
    (item: AgentItem, openDetail: (item: AgentItem) => void) => {
      const selected = selectedIds.has(itemKey(item));
      if (item.kind === 'action' && item.catalogAction) {
        const current = (getValues('tools') ?? []) as string[];
        setValue(
          'tools',
          setCatalogActionTools(
            current,
            item.id,
            selected ? undefined : item.catalogAction.operations,
          ),
          { shouldDirty: true },
        );
        return;
      }
      /** A file-backed built-in cannot be switched off by its flag while it holds
       * files — the row would stay selected and the save would disagree with it — so
       * send the user to the dialog that manages those files, as the tools list does. */
      if (selected && item.kind === 'builtin' && requiresFileManagerRemoval(item.id, fileCounts)) {
        openDetail(item);
        return;
      }
      const patch = computeToggleAction(item, { selected });
      switch (patch.type) {
        case 'configure':
          openDetail(item);
          break;
        case 'subagents':
          setValue('subagents', setSubagentsEnabled(getValues('subagents'), patch.enabled), {
            shouldDirty: true,
          });
          break;
        case 'handoffs-remove':
          setValue('edges', removeHandoffs(getValues('edges')), { shouldDirty: true });
          break;
        case 'builtin':
          setValue(patch.field as keyof AgentForm, patch.value as never, { shouldDirty: true });
          if (patch.field === AgentCapabilities.execute_code && patch.value === false) {
            setValue('tool_options', removeCodeExecutionCaller(getValues('tool_options')), {
              shouldDirty: true,
            });
          }
          break;
        case 'tool-add': {
          const current = (getValues('tools') ?? []) as string[];
          setValue('tools', Array.from(new Set([...current, patch.id])), { shouldDirty: true });
          break;
        }
        case 'tool-remove': {
          const current = (getValues('tools') ?? []) as string[];
          setValue(
            'tools',
            current.filter((t) => t !== patch.id),
            { shouldDirty: true },
          );
          uninstallToolCredentials(patch.id);
          break;
        }
        case 'mcp-add': {
          if (item.kind !== 'mcp') break;
          const toolIds =
            item.server.requestScoped || !item.server.tools?.length
              ? [mcpAllToken(item.id)]
              : (item.server.tools ?? []).map((t) => t.tool_id);
          const current = (getValues('tools') ?? []) as string[];
          setValue(
            'tools',
            Array.from(new Set([...current, mcpServerToken(item.id), ...toolIds])),
            { shouldDirty: true },
          );
          break;
        }
        case 'mcp-remove': {
          if (item.kind !== 'mcp') break;
          const toolIds = new Set((item.server.tools ?? []).map((t) => t.tool_id));
          const allServerNames = mcpServerIds(catalog);
          const current = (getValues('tools') ?? []) as string[];
          setValue(
            'tools',
            current.filter((t) => !matchesMcpServer(t, item.id, allServerNames) && !toolIds.has(t)),
            { shouldDirty: true },
          );
          break;
        }
        default:
          break;
      }
    },
    [getValues, setValue, selectedIds, uninstallToolCredentials, catalog, fileCounts],
  );

  const handleCardClick = useCallback(
    (item: AgentItem, openDetail: (item: AgentItem) => void) => {
      if (item.kind === 'action' && !item.catalogAction) {
        openDetail(item);
        return;
      }
      if (item.kind === 'builtin' && item.id === 'context') {
        openDetail(item);
        return;
      }
      const wasSelected = selectedIds.has(itemKey(item));
      /** Ready servers can resolve their tools with user credentials at runtime,
       * even when the instance catalog is empty. Unready servers still need setup;
       * a selected toolless server must remain removable. */
      if (
        item.kind === 'mcp' &&
        item.toolCount === 0 &&
        !wasSelected &&
        !(item.server.isReadyForAgent ?? item.server.isConnected)
      ) {
        openDetail(item);
        return;
      }
      if (!wasSelected && item.status === 'needs_setup') {
        openDetail(item);
        return;
      }
      handleToggle(item, openDetail);
    },
    [handleToggle, selectedIds],
  );

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      {/* The body carries the height from md, the way it did before this change, so
          the shell wraps it and the two cannot disagree: an explicit height on the
          shell would leave its difference from the body's 840px ceiling as dead
          space below the catalog on a tall screen. Below md the shell is the
          full-bleed sheet and the body is capped to the same 100dvh, because its
          `h-full` resolves against a grid area sized to the whole catalog. */}
      <OGDialogContent className="border-border-medium h-[100dvh] max-h-[100dvh] w-full max-w-full overflow-hidden rounded-none p-0 shadow-xl md:h-auto md:max-h-[92vh] md:w-11/12 md:max-w-[75rem] md:rounded-2xl">
        <OGDialogTitle className="sr-only">{localize('com_ui_tools_marketplace')}</OGDialogTitle>
        <OGDialogDescription className="sr-only">
          {localize('com_ui_tools_marketplace_description')}
        </OGDialogDescription>
        <Marketplace
          dialog
          catalog={catalog}
          selectedIds={selectedIds}
          onSelect={handleCardClick}
          renderDetail={(item, close) => (
            <ItemDialog item={item} agentId={agentId} onClose={close} />
          )}
        />
      </OGDialogContent>
    </OGDialog>
  );
}
