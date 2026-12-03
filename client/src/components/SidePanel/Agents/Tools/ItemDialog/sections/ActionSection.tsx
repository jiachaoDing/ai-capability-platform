import { useEffect } from 'react';
import type { ActionItem } from '../../items/types';
import ActionBackground from '../../../Actions/Background';
import { useAgentPanelContext } from '~/Providers';
import ActionEditor from '../../ActionEditor';

interface Props {
  item: ActionItem;
  agentId: string;
  onClose: () => void;
}

export default function ActionSection({ item, agentId, onClose }: Props) {
  const { setAction } = useAgentPanelContext();

  useEffect(() => {
    setAction(item.action);
    return () => setAction(undefined);
  }, [item.action, setAction]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <ActionBackground agentId={agentId} />
      <ActionEditor agentId={agentId} onClose={onClose} onDeleted={onClose} />
    </div>
  );
}
