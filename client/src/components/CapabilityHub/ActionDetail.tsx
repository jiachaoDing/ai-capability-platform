import { useMemo, useRef, useState } from 'react';
import { Wrench } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, EmptyState, OGDialog, OGDialogTemplate } from '@librechat/client';
import { openapiToFunction, validateAndParseOpenAPISpec } from 'librechat-data-provider';
import type { CatalogAction } from 'librechat-data-provider';
import type { Location } from './Layout';
import {
  ActionForm,
  ActionKeyDialog,
  ActionPublication,
  actionItem,
  actionPath,
  authLabels,
} from './Action';
import Layout, { OwnerNotice, PlatformUsage, Section } from './Layout';
import { useLocalize } from '~/hooks';
import Tools from './Tools';
import Copy from './Copy';

export default function ActionDetail({
  action,
  publisher,
  back,
  canEdit,
  editing,
}: {
  action: CatalogAction;
  publisher: string;
  back: Location;
  canEdit: boolean;
  editing?: 'general' | 'publishing';
}) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const editRef = useRef<HTMLAnchorElement>(null);
  const publishRef = useRef<HTMLAnchorElement>(null);
  const keyRef = useRef<HTMLButtonElement>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const type = localize('com_ui_hub_type_action');
  const count = action.operations.length;
  const status = action.status === 'draft' ? 'unpublished' : (action.status ?? 'unpublished');
  const messages = {
    unpublished: 'com_ui_hub_owner_draft',
    pending: action.published ? 'com_ui_action_owner_pending_update' : 'com_ui_hub_owner_pending',
    approved: 'com_ui_action_owner_published',
    rejected: 'com_ui_hub_owner_rejected',
  } as const;
  const path = { pathname: actionPath(action.id), search: back.search };
  const edit = { ...path, pathname: `${path.pathname}/edit` };
  const params = new URLSearchParams(back.search);
  params.set('tab', 'publishing');
  const publish = canEdit || action.published ? { ...edit, search: params.toString() } : undefined;
  const close = () => navigate(path, { replace: true });

  return (
    <>
      <Layout
        item={actionItem(action)}
        type={type}
        publisher={publisher}
        back={back}
        status={action.private ? status : undefined}
        actions={
          <>
            {action.auth === 'user' && (
              <Button ref={keyRef} type="button" onClick={() => setKeyOpen(true)}>
                {localize(action.configured ? 'com_ui_action_manage_key' : 'com_ui_hub_connect')}
              </Button>
            )}
            {canEdit && (
              <Button asChild variant="outline">
                <Link ref={editRef} to={edit}>
                  {localize('com_ui_edit')}
                </Link>
              </Button>
            )}
          </>
        }
        notice={
          action.private && (
            <OwnerNotice
              status={status}
              message={localize(messages[status])}
              reason={action.reason}
              listing={
                action.published
                  ? { pathname: actionPath(action.published), search: back.search }
                  : undefined
              }
              publish={publish}
              publishRef={publishRef}
            />
          )
        }
        overview={
          action.description ? (
            <Section title={localize('com_ui_hub_about')}>
              <p className="text-text-primary text-sm break-words whitespace-pre-wrap">
                {action.description}
              </p>
            </Section>
          ) : (
            <p className="text-text-secondary text-sm">{localize('com_ui_hub_overview_empty')}</p>
          )
        }
        tools={<Operations action={action} />}
        integration={<Integration action={action} />}
        facts={[
          [localize('com_ui_hub_fact_type'), type],
          [localize('com_ui_hub_fact_access'), localize(authLabels[action.auth])],
          [localize('com_ui_tools'), String(count)],
          [
            localize('com_ui_hub_fact_available'),
            [localize('com_ui_hub_surface_chat'), localize('com_ui_hub_surface_agents')].join(
              ' · ',
            ),
          ],
        ]}
      />
      {keyOpen && action.auth === 'user' && (
        <ActionKeyDialog action={action} trigger={keyRef} onClose={() => setKeyOpen(false)} />
      )}
      {editing && canEdit && (
        <ActionForm
          action={action}
          initialTab={editing}
          search={back.search}
          trigger={editing === 'publishing' ? publishRef : editRef}
          close={close}
        />
      )}
      {editing === 'publishing' && action.private && !canEdit && (
        <OGDialog open triggerRef={publishRef} onOpenChange={(open) => !open && close()}>
          <OGDialogTemplate
            title={localize('com_ui_hub_manage_publishing')}
            main={<ActionPublication action={action} search={back.search} />}
          />
        </OGDialog>
      )}
    </>
  );
}

function Operations({ action }: { action: CatalogAction }) {
  const localize = useLocalize();
  const signatures = useMemo(() => {
    const { spec } = validateAndParseOpenAPISpec(action.spec);
    if (!spec) return;
    try {
      const { functionSignatures } = openapiToFunction(spec);
      return new Map(functionSignatures.map((signature) => [signature.name, signature]));
    } catch {
      // Existing definitions can still list their stored operation names.
    }
  }, [action.spec]);
  if (!action.operations.length) {
    return <EmptyState icon={Wrench} description={localize('com_ui_hub_tools_empty')} />;
  }
  return (
    <Tools
      tools={action.operations.map((name) => {
        const signature = signatures?.get(name);
        return {
          name,
          description: signature?.description,
          input: signature?.parameters,
          summaryOnly: !signature,
        };
      })}
    />
  );
}

function Integration({ action }: { action: CatalogAction }) {
  const localize = useLocalize();
  const endpoint = localize('com_ui_action_endpoint');
  return (
    <div className="space-y-8">
      <PlatformUsage
        name={action.name}
        chat={localize('com_ui_action_chat_usage', { name: action.name })}
      />
      <Section title={endpoint}>
        <div className="border-border-light flex items-center gap-2 rounded-xl border py-3 ps-4 pe-2">
          <code className="text-text-primary min-w-0 flex-1 text-sm break-all">{action.url}</code>
          <Copy value={action.url} label={endpoint} />
        </div>
        <details>
          <summary className="text-text-primary focus-visible:ring-ring-primary cursor-pointer rounded-md text-sm font-medium focus-visible:ring-2">
            {localize('com_ui_action_spec')}
          </summary>
          <pre
            tabIndex={0}
            role="region"
            aria-label={localize('com_ui_action_spec')}
            className="bg-surface-secondary text-text-primary focus-visible:ring-ring-primary mt-2 max-h-96 overflow-auto rounded-md p-3 text-sm focus-visible:ring-2"
          >
            {action.spec}
          </pre>
        </details>
      </Section>
    </div>
  );
}
