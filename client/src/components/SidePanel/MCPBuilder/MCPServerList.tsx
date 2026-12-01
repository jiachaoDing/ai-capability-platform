import { useId } from 'react';
import { EmptyState, MCPIcon } from '@librechat/client';
import { PermissionTypes, Permissions } from 'librechat-data-provider';
import type { MCPPublicationCatalog, MCPServersListResponse } from 'librechat-data-provider';
import type { MCPServerStatusIconProps } from '~/components/MCP/MCPServerStatusIcon';
import type { TranslationKeys } from '~/hooks/useLocalize';
import type { MCPServerDefinition } from '~/hooks';
import { useLocalize, useHasAccess } from '~/hooks';
import MCPServerCard from './MCPServerCard';

interface MCPServerListProps {
  servers: MCPServerDefinition[];
  serversByName?: MCPServersListResponse;
  publication?: MCPPublicationCatalog;
  getServerStatusIconProps: (serverName: string) => MCPServerStatusIconProps;
  isFiltered?: boolean;
}

/**
 * Renders a list of MCP server cards with empty state handling
 */
export default function MCPServerList({
  servers,
  serversByName,
  publication,
  getServerStatusIconProps,
  isFiltered = false,
}: MCPServerListProps) {
  const localize = useLocalize();
  const id = useId();
  const canCreateEditMCPs = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.CREATE,
  });

  if (servers.length === 0) {
    if (isFiltered) {
      return <EmptyState icon={MCPIcon} description={localize('com_ui_no_mcp_servers_match')} />;
    }
    return (
      <EmptyState
        icon={MCPIcon}
        title={localize('com_ui_no_mcp_servers')}
        description={localize('com_ui_add_first_mcp_server')}
      />
    );
  }

  const groups: Record<
    'private' | 'public' | 'other',
    { label: TranslationKeys; rows: { server: MCPServerDefinition; system: boolean }[] }
  > = {
    private: { label: 'com_ui_mcp_servers_private', rows: [] },
    public: { label: 'com_ui_mcp_servers_public', rows: [] },
    other: { label: 'com_ui_mcp_servers_other', rows: [] },
  };
  const listed = new Set(publication?.listed);
  for (const server of servers) {
    const { dbId, serverName } = server;
    const source = serversByName?.[serverName]?.source;
    const system = source === 'yaml' || source === 'config';
    const row = { server, system };
    if (system || (dbId && listed.has(dbId))) {
      groups.public.rows.push(row);
    } else if (dbId && publication && Object.hasOwn(publication.originals, dbId)) {
      groups.private.rows.push(row);
    } else {
      groups.other.rows.push(row);
    }
  }

  return (
    <div className="space-y-4">
      {Object.entries(groups).map(([group, { label, rows }]) => {
        if (!rows.length) {
          return null;
        }
        const headingId = `${id}-${group}`;
        return (
          <div key={group}>
            <h3 id={headingId} className="text-text-secondary px-3 py-1.5 text-xs font-medium">
              {localize(label)}
            </h3>
            {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics after Tailwind's list-style reset. */}
            <ul role="list" aria-labelledby={headingId} className="space-y-2">
              {rows.map(({ server, system }) => (
                <li key={server.serverName}>
                  <MCPServerCard
                    server={server}
                    system={system}
                    getServerStatusIconProps={getServerStatusIconProps}
                    canCreateEditMCPs={canCreateEditMCPs}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
