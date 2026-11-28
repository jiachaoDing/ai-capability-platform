import { useRef, useState } from 'react';
import { Button } from '@librechat/client';
import {
  hasPermissions,
  PermissionBits,
  Permissions,
  PermissionTypes,
} from 'librechat-data-provider';
import type { MCPServerDefinition } from '~/hooks';
import Publication from '~/components/SidePanel/MCPBuilder/MCPServerDialog/Publication';
import MCPServerDialog from '~/components/SidePanel/MCPBuilder/MCPServerDialog';
import { useAuthContext, useHasAccess, useLocalize } from '~/hooks';

export default function McpManagement({
  author,
  server,
}: {
  author?: string | null;
  server?: MCPServerDefinition;
}) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const canCreate = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.CREATE,
  });
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  if (!user?.id || author !== user.id || !server?.dbId) {
    return <p className="text-text-secondary text-sm">{localize('com_ui_tools_mcp_hub_usage')}</p>;
  }
  const canEdit = canCreate && hasPermissions(server.effectivePermissions, PermissionBits.EDIT);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Publication source={server.dbId} user={user.id} showStatus />
      {canEdit && (
        <>
          <Button ref={trigger} type="button" variant="outline" onClick={() => setEditing(true)}>
            {localize('com_ui_edit_mcp_server')}
          </Button>
          {editing && (
            <MCPServerDialog
              open={editing}
              onOpenChange={setEditing}
              triggerRef={trigger}
              server={server}
            />
          )}
        </>
      )}
    </div>
  );
}
