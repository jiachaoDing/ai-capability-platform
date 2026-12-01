import { useState } from 'react';
import { isAxiosError } from 'axios';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dataService, MutationKeys, QueryKeys } from 'librechat-data-provider';
import { Alert, Button, OGDialog, OGDialogTemplate, OGDialogTrigger } from '@librechat/client';
import type { MCPPublicationResponse, MCPPublicationStatus } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';
import { date, publication } from '~/components/CapabilityHub/status';
import Pill from '~/components/CapabilityHub/Pill';
import { useLocalize } from '~/hooks';

const errors = {
  mcp_publish_unsupported_config: 'com_ui_mcp_publish_unsupported_config',
  mcp_publish_unsafe_config: 'com_ui_mcp_publish_unsafe_config',
  mcp_publish_service_key: 'com_ui_mcp_publish_service_key',
  mcp_publish_client_secret: 'com_ui_mcp_publish_client_secret',
  mcp_publish_sensitive_header: 'com_ui_mcp_publish_sensitive_header',
  mcp_publish_missing_listing: 'com_ui_hub_publish_required',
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
  dirty = false,
  validate,
}: {
  source: string;
  user: string;
  showStatus?: boolean;
  dirty?: boolean;
  validate?: (missing?: string[]) => boolean;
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
      client.setQueryData<MCPPublicationResponse>(key, (previous) => ({ ...previous, ...data }));
      void client.invalidateQueries([QueryKeys.mcpReviews, user]);
      void client.invalidateQueries([QueryKeys.mcpPublicationCatalog, user]);
    },
    onError: (error) => {
      const response = isAxiosError<{ code?: string; fields?: string[] }>(error)
        ? error.response?.data
        : undefined;
      if (
        response?.code === 'mcp_publish_missing_listing' &&
        Array.isArray(response.fields) &&
        validate
      ) {
        setOpen(false);
        validate(response.fields);
      }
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
      <p role="status" className="text-text-secondary text-sm">
        {localize('com_ui_loading')}
      </p>
    ) : null;
  }
  if (showStatus && query.isError && !open) {
    return (
      <Alert variant="error">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>{localize('com_ui_mcp_publish_error')}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {localize('com_ui_mcp_publish_retry')}
          </Button>
        </div>
      </Alert>
    );
  }
  const pending = query.data?.pending;
  const review = query.data?.review;
  const published =
    query.data?.published ?? (review?.status === 'approved' ? { version: 1 } : undefined);
  let state: MCPPublicationStatus = 'unpublished';
  if (pending) {
    state = 'pending';
  } else if (review?.status === 'rejected') {
    state = 'rejected';
  } else if (published) {
    state = 'approved';
  }
  let description: TranslationKeys = pending
    ? 'com_ui_mcp_publish_pending_description'
    : 'com_ui_mcp_publish_description';
  if (published && !pending) {
    description = 'com_ui_hub_publish_revision_description';
  }
  const busy = submit.isLoading || withdraw.isLoading;
  const code = errorCode(submit.error ?? withdraw.error);
  const error = code && Object.hasOwn(errors, code) ? errors[code as keyof typeof errors] : null;
  let titleKey: TranslationKeys = 'com_ui_mcp_publish';
  let action: TranslationKeys = 'com_ui_mcp_publish_submit';
  if (pending) {
    titleKey = 'com_ui_mcp_publish_pending';
    action = 'com_ui_mcp_publish_withdraw';
  } else if (published) {
    titleKey = action = 'com_ui_hub_publish_revision';
  }
  const title = localize(titleKey);
  const triggers: Record<MCPPublicationStatus, TranslationKeys> = {
    unpublished: 'com_ui_mcp_publish_submit',
    pending: 'com_ui_mcp_publish_withdraw',
    approved: 'com_ui_hub_publish_revision',
    rejected: published ? 'com_ui_hub_publish_revision' : 'com_ui_hub_publish_resubmit',
  };
  const dialog = (
    <OGDialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          if (!pending && (dirty || (validate && !validate()))) return;
          submit.reset();
          withdraw.reset();
          void query.refetch();
        }
        setOpen(next);
      }}
    >
      <OGDialogTrigger asChild>
        <Button
          type="button"
          variant={showStatus && !pending ? 'default' : 'outline'}
          disabled={dirty && !pending}
        >
          {showStatus ? localize(triggers[state]) : title}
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
                {localize('com_ui_mcp_publish_submitted', { 0: date(pending.submittedAt) })}
              </p>
            )}
            {(query.isError || submit.isError || withdraw.isError) && (
              <p role="alert">{localize(error ?? 'com_ui_mcp_publish_error')}</p>
            )}
          </div>
        }
        selection={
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
        }
      />
    </OGDialog>
  );
  if (!showStatus) {
    return dialog;
  }

  const help: Record<MCPPublicationStatus, TranslationKeys> = {
    unpublished: 'com_ui_hub_publish_draft_help',
    pending: published ? 'com_ui_hub_publish_pending_update_help' : 'com_ui_hub_publish_pending_help',
    approved: 'com_ui_hub_publish_live_help',
    rejected: 'com_ui_hub_publish_rejected_help',
  };
  const { tone, label } = publication[state];
  const listing = published?.serverName
    ? `/capability-hub/mcp/${encodeURIComponent(published.serverName)}`
    : undefined;
  return (
    <section className="border-border-light space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-text-primary text-sm font-semibold">
            {localize('com_ui_hub_listing')}
          </h3>
          <p className="text-text-secondary text-sm">
            {localize(help[state], {
              date: pending ? date(pending.submittedAt) : '',
              version: published?.version ?? 1,
            })}
          </p>
        </div>
        <Pill tone={tone} role="status">
          {state === 'approved' && published
            ? `${localize(label)} · ${localize('com_ui_hub_version', { version: published.version })}`
            : localize(label)}
        </Pill>
      </div>
      {state === 'rejected' && review?.reason && (
        <Alert variant="warning" role="note">
          <p className="text-text-primary break-words whitespace-pre-wrap">
            {localize('com_ui_mcp_review_reason_value', { reason: review.reason })}
          </p>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {dialog}
        {listing && (
          <Button asChild variant="outline">
            <Link to={listing}>{localize('com_ui_hub_view_listing')}</Link>
          </Button>
        )}
        {dirty && !pending && (
          <p className="text-text-secondary text-xs">{localize('com_ui_hub_save_before_publish')}</p>
        )}
      </div>
    </section>
  );
}
