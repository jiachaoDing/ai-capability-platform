import { Wrench } from 'lucide-react';
import { Button, EmptyState, Skeleton } from '@librechat/client';
import { useMCPToolSchemas } from '~/data-provider/MCP/queries';
import { useAuthContext, useLocalize } from '~/hooks';
import Tools from '~/components/CapabilityHub/Tools';

export default function ToolCatalog({
  server,
  needsConnection,
  failed,
  deferred,
}: {
  server: string;
  needsConnection?: boolean;
  failed?: boolean;
  deferred?: boolean;
}) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const query = useMCPToolSchemas(server, user);
  if (query.isInitialLoading) {
    return (
      <div role="status" aria-label={localize('com_ui_loading')} className="space-y-2">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  const requiresAuth =
    query.data?.authorizationState === 'reauth_required' ||
    (query.data?.discoveryStatus !== 'ready' && needsConnection);
  if (
    query.isError ||
    (failed && !query.data?.tools.length) ||
    (query.data?.discoveryStatus === 'unavailable' && !requiresAuth && !deferred)
  ) {
    return (
      <EmptyState
        icon={Wrench}
        description={localize('com_ui_hub_tools_error')}
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {localize('com_ui_retry')}
          </Button>
        }
      />
    );
  }
  if (!query.data?.tools.length) {
    const availability = requiresAuth ? 'com_ui_hub_tools_connect' : 'com_ui_hub_tools_empty';
    const key = deferred ? 'com_ui_tools_mcp_runtime_tools_available' : availability;
    return (
      <div role="status">
        <EmptyState icon={Wrench} description={localize(key)} />
      </div>
    );
  }
  return (
    <Tools
      tools={query.data.tools.map(
        ({ pluginKey, name, serverToolName, description, inputSchema, outputSchema }) => ({
          id: pluginKey,
          name: serverToolName ?? name,
          description,
          input: inputSchema,
          output: outputSchema,
        }),
      )}
    />
  );
}
