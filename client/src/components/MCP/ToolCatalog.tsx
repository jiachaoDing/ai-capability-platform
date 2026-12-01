import { useState } from 'react';
import { ChevronDown, Wrench } from 'lucide-react';
import {
  Button,
  Skeleton,
  Collapsible,
  EmptyState,
  CollapsibleContent,
  CollapsibleTrigger,
  disclosureChevronVariants,
} from '@librechat/client';
import { useMCPToolSchemas } from '~/data-provider/MCP/queries';
import { useAuthContext, useLocalize } from '~/hooks';

type Schema = Record<string, unknown>;

interface Field {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  options?: string[];
}

function record(value: unknown): Schema | undefined {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Schema)
    : undefined;
}

function typeOf(schema: Schema | undefined): string {
  if (!schema) return 'any';
  const { type, items, anyOf, oneOf } = schema;
  if (Array.isArray(type)) return type.join(' | ');
  if (type === 'array') return `${typeOf(record(items))}[]`;
  if (typeof type === 'string') return type;
  const union = Array.isArray(anyOf) ? anyOf : Array.isArray(oneOf) ? oneOf : undefined;
  if (union) return union.map((entry) => typeOf(record(entry))).join(' | ');
  return 'any';
}

/** Top-level properties of an object schema, in the order the server declared them. */
function fields(schema: Schema | undefined): Field[] {
  const properties = record(schema?.properties);
  if (!properties) return [];
  const required = new Set(Array.isArray(schema?.required) ? schema.required.map(String) : []);
  return Object.entries(properties).map(([name, value]) => {
    const property = record(value);
    const options = Array.isArray(property?.enum) ? property.enum.map(String) : undefined;
    return {
      name,
      type: typeOf(property),
      required: required.has(name),
      description: typeof property?.description === 'string' ? property.description : undefined,
      options,
    };
  });
}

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
  const { tools } = query.data;
  return (
    <section aria-label={localize('com_ui_tools')} className="space-y-3">
      <p className="text-text-secondary text-sm">
        {localize(tools.length === 1 ? 'com_ui_hub_tool_count_one' : 'com_ui_hub_tool_count', {
          count: tools.length,
        })}
      </p>
      <ul className="border-border-light divide-border-light divide-y overflow-hidden rounded-xl border">
        {tools.map(({ pluginKey, name, serverToolName, description, inputSchema, outputSchema }) => (
          <Tool
            key={pluginKey}
            name={serverToolName ?? name}
            description={description}
            input={inputSchema}
            output={outputSchema}
          />
        ))}
      </ul>
    </section>
  );
}

function Tool({
  name,
  description,
  input,
  output,
}: {
  name: string;
  description?: string;
  input?: Schema;
  output?: Schema;
}) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  const parameters = fields(input);
  const returns = fields(output);
  return (
    <li>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="hover:bg-surface-hover focus-visible:ring-ring-primary flex w-full items-start gap-3 px-4 py-3 text-start transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset">
          <span className="min-w-0 flex-1">
            <span className="text-text-primary block font-mono text-sm font-medium break-all">
              {name}
            </span>
            <span
              className={
                open
                  ? 'text-text-secondary mt-1 block text-sm break-words whitespace-pre-wrap'
                  : 'text-text-secondary mt-1 line-clamp-1 block text-sm break-words'
              }
            >
              {description || localize('com_ui_mcp_no_description')}
            </span>
          </span>
          <span className="text-text-tertiary mt-0.5 hidden shrink-0 text-xs sm:inline">
            {localize(
              parameters.length === 1 ? 'com_ui_hub_param_count_one' : 'com_ui_hub_param_count',
              { count: parameters.length },
            )}
          </span>
          <ChevronDown
            className={disclosureChevronVariants({ expanded: open, className: 'mt-0.5 size-4' })}
            aria-hidden="true"
          />
        </CollapsibleTrigger>
        <CollapsibleContent motion="height" className="overflow-hidden">
          <div className="space-y-4 px-4 pt-1 pb-4">
            <Fields title={localize('com_ui_hub_parameters')} entries={parameters} />
            {output && (
              <Fields
                title={localize('com_ui_hub_returns')}
                entries={returns}
                fallback={typeOf(output)}
              />
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

function Fields({
  title,
  entries,
  fallback,
}: {
  title: string;
  entries: Field[];
  fallback?: string;
}) {
  const localize = useLocalize();
  return (
    <div className="space-y-2">
      <h4 className="text-text-secondary text-xs font-medium tracking-wide uppercase">{title}</h4>
      {entries.length === 0 ? (
        <p className="text-text-tertiary text-sm">
          {fallback ? (
            <code className="font-mono">{fallback}</code>
          ) : (
            localize('com_ui_hub_no_parameters')
          )}
        </p>
      ) : (
        <ul className="bg-surface-secondary divide-border-light divide-y rounded-lg">
          {entries.map((entry) => (
            <li key={entry.name} className="space-y-1 px-3 py-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <code className="text-text-primary font-mono text-sm font-medium break-all">
                  {entry.name}
                </code>
                <code className="text-text-secondary font-mono text-xs">{entry.type}</code>
                {entry.required && (
                  <span className="text-status-warning text-xs font-medium">
                    {localize('com_ui_hub_required')}
                  </span>
                )}
              </div>
              {entry.description && (
                <p className="text-text-secondary text-sm break-words whitespace-pre-wrap">
                  {entry.description}
                </p>
              )}
              {entry.options && entry.options.length > 0 && (
                <p className="text-text-secondary text-xs">
                  {localize('com_ui_hub_one_of')}{' '}
                  {entry.options.map((option, index) => (
                    <span key={option}>
                      {index > 0 && ', '}
                      <code className="font-mono">{option}</code>
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
