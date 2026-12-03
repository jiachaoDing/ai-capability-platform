import { useId, useState } from 'react';
import { Button, Label, Spinner, Textarea } from '@librechat/client';
import type { CatalogActionDecision, CatalogActionReview } from 'librechat-data-provider';
import type { FormEvent } from 'react';
import { useActionReviews, useActionWrite } from '~/data-provider/Actions/catalog';
import { useLocalize } from '~/hooks';
import { authLabels } from './Action';
import { date } from './status';

function ReviewEntry({ entry }: { entry: CatalogActionReview }) {
  const localize = useLocalize();
  const write = useActionWrite();
  const reasonId = useId();
  const [rejecting, setRejecting] = useState(false);
  const decide = (decision: CatalogActionDecision) => {
    write.mutate({ type: 'decide', id: entry.id, review: entry.request, decision });
  };
  const reject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const reason = String(data.get('reason') ?? '').trim();
    if (reason) decide({ approve: false, reason });
  };
  return (
    <li className="border-border-light bg-surface-primary rounded-xl border p-4">
      <details>
        <summary className="cursor-pointer font-semibold">{entry.name}</summary>
        <div className="mt-3 grid gap-3">
          {entry.description && <p className="whitespace-pre-wrap">{entry.description}</p>}
          <p className="text-text-secondary text-sm break-all">{entry.url}</p>
          <p className="text-text-secondary text-sm">{localize(authLabels[entry.auth])}</p>
          <p className="text-text-secondary text-sm">{date(entry.submittedAt)}</p>
          <pre className="bg-surface-secondary max-h-96 overflow-auto rounded-md p-3 text-sm">
            {entry.spec}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={write.isLoading}
              onClick={() => decide({ approve: true })}
            >
              {localize('com_ui_action_approve')}
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-expanded={rejecting}
              disabled={write.isLoading}
              onClick={() => setRejecting(!rejecting)}
            >
              {localize('com_ui_action_reject')}
            </Button>
          </div>
          {rejecting && (
            <form onSubmit={reject} className="grid gap-2">
              <Label htmlFor={reasonId}>{localize('com_ui_action_reject_reason')}</Label>
              <Textarea id={reasonId} name="reason" maxLength={2000} required />
              <div>
                <Button type="submit" disabled={write.isLoading}>
                  {localize('com_ui_action_reject')}
                </Button>
              </div>
            </form>
          )}
          {write.isError && <p role="alert">{localize('com_ui_action_write_error')}</p>}
        </div>
      </details>
    </li>
  );
}

export default function ActionReview() {
  const localize = useLocalize();
  const query = useActionReviews();
  return (
    <section className="mx-auto w-full max-w-4xl space-y-5 px-1 py-1 md:px-2">
      <h2 className="text-xl font-semibold">{localize('com_ui_action_review')}</h2>
      {query.isInitialLoading && (
        <div role="status" aria-label={localize('com_ui_loading')}>
          <Spinner />
        </div>
      )}
      {query.isError && (
        <div role="alert" className="flex items-center gap-2">
          <span>{localize('com_ui_tools_marketplace_load_error')}</span>
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {localize('com_ui_retry')}
          </Button>
        </div>
      )}
      {query.data?.length === 0 && <p role="status">{localize('com_ui_action_review_empty')}</p>}
      {Boolean(query.data?.length) && (
        <ul className="space-y-2">
          {query.data?.map((entry) => (
            <ReviewEntry key={entry.request} entry={entry} />
          ))}
        </ul>
      )}
    </section>
  );
}
