import { useEffect, useState } from 'react';
import copy from 'copy-to-clipboard';
import { Check, Copy as CopyIcon } from 'lucide-react';
import { IconButton, TooltipAnchor, useToastContext } from '@librechat/client';
import { useLocalize } from '~/hooks';

/** Copies a single value, confirming in place and announcing failure through the toast. */
export default function Copy({ value, label }: { value: string; label: string }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const Icon = copied ? Check : CopyIcon;
  return (
    <TooltipAnchor
      description={localize(copied ? 'com_ui_copied' : 'com_ui_copy')}
      render={
        <IconButton
          label={`${localize('com_ui_copy')} · ${label}`}
          size="sm"
          shape="square"
          onClick={() => {
            if (copy(value)) {
              setCopied(true);
            } else {
              showToast({ message: localize('com_ui_copy_failed'), status: 'error' });
            }
          }}
        >
          <Icon className="text-text-secondary size-4" aria-hidden="true" />
        </IconButton>
      }
    />
  );
}
