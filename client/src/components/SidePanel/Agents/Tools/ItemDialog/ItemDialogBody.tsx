import { Link } from 'react-router-dom';
import type { AgentItem, BuiltinItem } from '../items/types';
import type { McpCatalog } from './sections/McpSection';
import BuiltinSection, { BuiltinDetails } from './sections/BuiltinSection';
import { ActionKey, authLabels } from '~/components/CapabilityHub/Action';
import ToolSection, { ToolDetails } from './sections/ToolSection';
import McpSection, { McpDetails } from './sections/McpSection';
import ActionSection from './sections/ActionSection';
import SkillSection from './sections/SkillSection';
import { useAgentFileEntries } from '../hooks';
import { useLocalize } from '~/hooks';

interface Props {
  item: AgentItem;
  agentId: string;
  onClose: () => void;
}

export default function ItemDialogBody({ item, agentId, onClose }: Props) {
  if (item.kind === 'builtin') {
    return <AgentBuiltin item={item} agentId={agentId} />;
  }
  if (item.kind === 'tool') {
    return <ToolSection item={item} />;
  }
  if (item.kind === 'skill') {
    return <SkillSection item={item} />;
  }
  if (item.kind === 'mcp') {
    return <McpSection item={item} />;
  }
  if (item.catalogAction) return <CatalogActionBody item={item.catalogAction} />;
  return <ActionSection item={item} agentId={agentId} onClose={onClose} />;
}

function CatalogActionBody({
  item,
}: {
  item: NonNullable<Extract<AgentItem, { kind: 'action' }>['catalogAction']>;
}) {
  const localize = useLocalize();
  return (
    <div className="grid gap-3">
      <p>{localize(authLabels[item.auth])}</p>
      {item.auth === 'user' && <ActionKey action={item} />}
      <Link
        className="w-fit underline"
        to={`/capability-hub/action/${encodeURIComponent(item.id)}`}
      >
        {localize('com_ui_capability_hub')}
      </Link>
    </div>
  );
}

function AgentBuiltin({ item, agentId }: { item: BuiltinItem; agentId: string }) {
  const { contextFiles, knowledgeFiles, codeFiles } = useAgentFileEntries();
  return (
    <BuiltinSection
      builtinId={item.id}
      agentId={agentId}
      contextFiles={contextFiles}
      knowledgeFiles={knowledgeFiles}
      codeFiles={codeFiles}
      description={item.description}
    />
  );
}

export function CatalogItemBody({ item, mcp }: { item: AgentItem; mcp: McpCatalog }) {
  switch (item.kind) {
    case 'builtin':
      return <BuiltinDetails builtinId={item.id} description={item.description} />;
    case 'tool':
      return <ToolDetails item={item} />;
    case 'mcp':
      return <McpDetails item={item} {...mcp} capabilityHub />;
    default:
      return null;
  }
}
