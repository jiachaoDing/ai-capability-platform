import { useState } from 'react';
import { isAxiosError } from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dataService, MutationKeys, QueryKeys } from 'librechat-data-provider';
import { Button, OGDialog, OGDialogTemplate, OGDialogTrigger } from '@librechat/client';
import type { TranslationKeys } from '~/hooks/useLocalize';
import { useLocalize } from '~/hooks';

const errors = {
  mcp_publish_unsupported_config: 'com_ui_mcp_publish_unsupported_config',
  mcp_publish_unsafe_config: 'com_ui_mcp_publish_unsafe_config',
  mcp_publish_service_key: 'com_ui_mcp_publish_service_key',
  mcp_publish_client_secret: 'com_ui_mcp_publish_client_secret',
  mcp_publish_sensitive_header: 'com_ui_mcp_publish_sensitive_header',
  mcp_publish_already_pending: 'com_ui_mcp_publish_already_pending',
  mcp_publish_already_approved: 'com_ui_mcp_publish_already_approved',
  mcp_publish_not_pending: 'com_ui_mcp_publish_not_pending',
} as const;

function errorCode(error: unknown): string | undefined {
  return isAxiosError<{ code?: string }>(error) ? error.response?.data?.code : undefined;
}

export default function Publication({
  source,
  user,
  showStatus = false,
}: {
  source: string;
  user: string;
  showStatus?: boolean;
}) {
  const localize = useLocalize();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const key = [QueryKeys.mcpPublication, user, source];
  const query = useQuery(key, () => dataService.getMCPPublication(source), {
    retry: false,
    refetchOnWindowFocus: true,
  });
  const submit = useMutation(() => dataService.submitMCPPublication(source), {
    mutationKey: [MutationKeys.submitMCPPublication, source],
    onSettled: () => client.invalidateQueries(key),
    onSuccess: (data) => {
      client.setQueryData(key, data);
      void client.invalidateQueries([QueryKeys.mcpReviews, user]);
      void client.invalidateQueries([QueryKeys.mcpPublicationCatalog, user]);
    },
  });
  const withdraw = useMutation((id: string) => dataService.withdrawMCPPublication(source, id), {
    mutationKey: [MutationKeys.withdrawMCPPublication, source],
    onSettled: () => client.invalidateQueries(key),
    onSuccess: (data) => {
      client.setQueryData(key, data);
      void client.invalidateQueries([QueryKeys.mcpReviews, user]);
      void client.invalidateQueries([QueryKeys.mcpPublicationCatalog, user]);
    },
  });
  if (errorCode(query.error) === 'mcp_publish_not_found') {
    return null;
  }
  if (query.isLoading) {
    return showStatus ? (
      <p className="text-text-secondary text-sm">{localize('com_ui_loading')}</p>
    ) : null;
  }
  if (showStatus && query.isError && !open) {
    return (
      <>
        <p role="alert" className="text-text-secondary text-sm">
          {localize('com_ui_mcp_publish_error')}
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {localize('com_ui_mcp_publish_retry')}
        </Button>
      </>
    );
  }
  const pending = query.data?.pending;
  const review = query.data?.review;
  const approved = review?.status === 'approved';
  const states = {
    approved: 'com_ui_mcp_review_approved',
    rejected: 'com_ui_mcp_review_rejected',
  } as const;
  const status = pending
    ? 'com_ui_mcp_publish_pending'
    : ((review && states[review.status]) ?? 'com_ui_mcp_publish_idle');
  let description: TranslationKeys = pending
    ? 'com_ui_mcp_publish_pending_description'
    : 'com_ui_mcp_publish_description';
  if (approved) {
    description = 'com_ui_mcp_publish_already_approved';
  }
  const busy = submit.isLoading || withdraw.isLoading;
  const code = errorCode(submit.error ?? withdraw.error);
  const error = code && Object.hasOwn(errors, code) ? errors[code as keyof typeof errors] : null;
  const title = localize(pending || approved ? status : 'com_ui_mcp_publish');
  const action = pending ? 'com_ui_mcp_publish_withdraw' : 'com_ui_mcp_publish_submit';
  if (approved && !open) {
    return (
      <p role="status" className="text-text-secondary text-sm">
        {localize(status)}
      </p>
    );
  }
  const rejection = review?.reason && (
    <p className="text-text-secondary text-sm break-words whitespace-pre-wrap">
      {localize('com_ui_mcp_review_reason_value', { reason: review.reason })}
    </p>
  );
  const dialog = (
    <OGDialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          submit.reset();
          withdraw.reset();
          void query.refetch();
        }
        setOpen(next);
      }}
    >
      <OGDialogTrigger asChild>
        <Button type="button" variant="outline">
          {showStatus && pending ? localize('com_ui_mcp_publish_withdraw') : title}
        </Button>
      </OGDialogTrigger>
      <OGDialogTemplate
        title={title}
        className="w-11/12 max-w-md"
        description={localize(description)}
        main={
          <div className="space-y-2 text-sm">
            {pending && (
              <p role="status">
                {localize('com_ui_mcp_publish_submitted', {
                  0: new Date(pending.submittedAt).toLocaleString(),
                })}
              </p>
            )}
            {!showStatus && rejection}
            {(query.isError || submit.isError || withdraw.isError) && (
              <p role="alert">{localize(error ?? 'com_ui_mcp_publish_error')}</p>
            )}
          </div>
        }
        selection={
          approved ? undefined : (
            <Button
              type="button"
              disabled={busy || query.isFetching}
              onClick={() => {
                if (query.isError) {
                  void query.refetch();
                } else if (pending) {
                  submit.reset();
                  withdraw.mutate(pending.id);
                } else {
                  withdraw.reset();
                  submit.mutate();
                }
              }}
            >
              {localize(query.isError ? 'com_ui_mcp_publish_retry' : action)}
            </Button>
          )
        }
      />
    </OGDialog>
  );
  if (!showStatus) {
    return dialog;
  }
  return (
    <>
      <p role="status" className="text-text-secondary text-sm">
        {localize(status)}
      </p>
      {rejection}
      {dialog}
    </>
  );
}
