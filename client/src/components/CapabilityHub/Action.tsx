import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthorizationTypeEnum } from 'librechat-data-provider';
import {
  Button,
  Input,
  Label,
  OGDialog,
  OGDialogContent,
  OGDialogDescription,
  OGDialogTitle,
  OGDialogTemplate,
  OGDialogTrigger,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@librechat/client';
import type {
  CatalogAction,
  CatalogActionAuth,
  CatalogActionSummary,
} from 'librechat-data-provider';
import type { FormEvent, RefObject } from 'react';
import type { ActionItem } from '~/components/SidePanel/Agents/Tools/items/types';
import { useActionDetail, useActionWrite } from '~/data-provider/Actions/catalog';
import { useLocalize } from '~/hooks';

export const authLabels = {
  none: 'com_ui_action_auth_none',
  author: 'com_ui_action_auth_author',
  user: 'com_ui_action_auth_user',
} as const;

export function actionItem(action: CatalogActionSummary): ActionItem {
  return {
    kind: 'action',
    id: action.id,
    name: action.name,
    description: action.description,
    iconKey: 'action',
    ownedByUser: action.private,
    catalogAction: action,
    endpointCount: action.operations.length,
    status: action.configured ? undefined : 'needs_setup',
  };
}

export function actionPath(id: string) {
  return `/capability-hub/action/${encodeURIComponent(id)}`;
}

const field = 'grid gap-1.5';
const select =
  'border-border-medium bg-surface-primary text-text-primary rounded-md border px-3 py-2';

export function ActionForm({
  action,
  close,
  trigger,
  initialTab = 'general',
  search,
}: {
  action?: CatalogAction;
  close: () => void;
  trigger: RefObject<HTMLElement | null>;
  initialTab?: 'general' | 'publishing';
  search?: string;
}) {
  const localize = useLocalize();
  const write = useActionWrite();
  const formId = useId();
  const [auth, setAuth] = useState<CatalogActionAuth>(action?.auth ?? 'none');
  const [scheme, setScheme] = useState(action?.scheme ?? AuthorizationTypeEnum.Bearer);
  const [error, setError] = useState(false);
  const [original] = useState(action);
  const [saved, setSaved] = useState<CatalogAction>();
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<string>(initialTab);
  // The inputs belong to the revision the editor opened or most recently saved.
  const current = saved ?? original;
  const publication = action && action.version === current?.version ? action : current;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(false);
    const form = event.currentTarget;
    // Reveal the owning tab before the browser focuses an invalid field.
    const invalid = form.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      'input:invalid, textarea:invalid',
    );
    if (invalid) {
      setTab(invalid.name === 'name' ? 'general' : 'connection');
      requestAnimationFrame(() => invalid.reportValidity());
      return;
    }
    const data = new FormData(form);
    const key = String(data.get('key') ?? '');
    try {
      const saved = await write.mutateAsync({
        type: 'save',
        id: current?.id,
        data: {
          name: String(data.get('name') ?? ''),
          description: String(data.get('description') ?? ''),
          spec: String(data.get('spec') ?? ''),
          auth,
          scheme: auth === 'none' ? undefined : scheme,
          header:
            auth !== 'none' && scheme === AuthorizationTypeEnum.Custom
              ? String(data.get('header') ?? '')
              : undefined,
          key: key || undefined,
          version: current?.version,
        },
      });
      if (saved) {
        setSaved(saved);
        setDirty(false);
        const secret = form.querySelector<HTMLInputElement>('input[name="key"]');
        if (secret) secret.value = '';
      }
    } catch {
      setError(true);
    } finally {
      write.reset();
    }
  };

  const general = (
    <div className="grid gap-4">
      <div className={field}>
        <Label htmlFor={`${formId}-name`}>{localize('com_ui_name')}</Label>
        <Input
          id={`${formId}-name`}
          name="name"
          defaultValue={original?.name}
          required
          maxLength={100}
        />
      </div>
      <div className={field}>
        <Label htmlFor={`${formId}-description`}>{localize('com_ui_description')}</Label>
        <Textarea
          id={`${formId}-description`}
          name="description"
          defaultValue={original?.description}
          maxLength={2000}
        />
      </div>
    </div>
  );
  const connection = (
    <div className="grid gap-4">
      <div className={field}>
        <Label htmlFor={`${formId}-spec`}>{localize('com_ui_action_spec')}</Label>
        <Textarea
          id={`${formId}-spec`}
          name="spec"
          defaultValue={original?.spec}
          required
          maxLength={250000}
          rows={12}
          spellCheck={false}
          aria-describedby={`${formId}-spec-help`}
        />
        <p id={`${formId}-spec-help`} className="text-text-secondary text-sm">
          {localize('com_ui_action_spec_help')}
        </p>
      </div>
      <div className={field}>
        <Label htmlFor={`${formId}-auth`}>{localize('com_ui_action_auth')}</Label>
        <select
          className={select}
          id={`${formId}-auth`}
          value={auth}
          onChange={(event) => setAuth(event.currentTarget.value as CatalogActionAuth)}
        >
          {Object.entries(authLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {localize(label)}
            </option>
          ))}
        </select>
      </div>
      {auth !== 'none' && (
        <div className={field}>
          <Label htmlFor={`${formId}-scheme`}>{localize('com_ui_action_key_scheme')}</Label>
          <select
            className={select}
            id={`${formId}-scheme`}
            value={scheme}
            onChange={(event) => setScheme(event.currentTarget.value as AuthorizationTypeEnum)}
          >
            <option value={AuthorizationTypeEnum.Bearer}>{localize('com_ui_bearer')}</option>
            <option value={AuthorizationTypeEnum.Basic}>{localize('com_ui_basic')}</option>
            <option value={AuthorizationTypeEnum.Custom}>
              {localize('com_ui_action_custom_header')}
            </option>
          </select>
        </div>
      )}
      {auth !== 'none' && scheme === AuthorizationTypeEnum.Custom && (
        <div className={field}>
          <Label htmlFor={`${formId}-header`}>{localize('com_ui_action_custom_header')}</Label>
          <Input
            id={`${formId}-header`}
            name="header"
            required
            defaultValue={current?.header}
            maxLength={100}
          />
        </div>
      )}
      {auth === 'author' && (
        <div className={field}>
          <Label htmlFor={`${formId}-key`}>{localize('com_ui_action_key')}</Label>
          <Input
            id={`${formId}-key`}
            name="key"
            type="password"
            autoComplete="new-password"
            required={current?.auth !== 'author'}
            maxLength={4096}
            aria-describedby={`${formId}-key-help`}
          />
          <p id={`${formId}-key-help`} className="text-text-secondary text-sm">
            {localize(
              current?.auth === 'author'
                ? 'com_ui_action_key_replace'
                : 'com_ui_action_author_key_help',
            )}
          </p>
        </div>
      )}
    </div>
  );
  const content = (
    <form
      id={formId}
      className="grid gap-4"
      onSubmit={save}
      onChange={() => setDirty(true)}
      noValidate
    >
      <fieldset className="grid gap-4" disabled={write.isLoading}>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList variant="underline" aria-label={localize('com_ui_hub_editor')}>
            <TabsTrigger variant="underline" value="general">
              {localize('com_ui_hub_general')}
            </TabsTrigger>
            <TabsTrigger variant="underline" value="connection">
              {localize('com_ui_hub_connection')}
            </TabsTrigger>
            <TabsTrigger variant="underline" value="publishing">
              {localize('com_ui_hub_publishing')}
            </TabsTrigger>
          </TabsList>
          <TabsContent variant="underline" value="general" forceMount hidden={tab !== 'general'}>
            {general}
          </TabsContent>
          <TabsContent
            variant="underline"
            value="connection"
            forceMount
            hidden={tab !== 'connection'}
          >
            {connection}
          </TabsContent>
          <TabsContent variant="underline" value="publishing">
            {publication && !dirty ? (
              <ActionPublicationPanel action={publication} search={search} created={!original} />
            ) : (
              <p className="text-text-secondary text-sm">
                {localize('com_ui_hub_save_before_publish')}
              </p>
            )}
          </TabsContent>
        </Tabs>
      </fieldset>
      {saved && !dirty && !error && <p role="status">{localize('com_ui_action_draft_saved')}</p>}
      {error && (
        <p role="alert" className="text-text-destructive text-sm">
          {localize('com_ui_action_save_error')}
        </p>
      )}
    </form>
  );
  const label = current ? 'com_ui_update' : 'com_ui_create';
  return (
    <OGDialog
      open
      onOpenChange={(open) => {
        if (!open && !write.isLoading) close();
      }}
      triggerRef={trigger}
    >
      <OGDialogTemplate
        title={localize(current ? 'com_ui_action_edit' : 'com_ui_tools_new_action')}
        showCloseButton={false}
        cancelDisabled={write.isLoading}
        className="h-[min(46rem,90dvh)] w-11/12 grid-rows-[auto_minmax(0,1fr)_auto] md:max-w-3xl"
        mainClassName="overflow-y-auto"
        footerClassName="sm:justify-between"
        main={content}
        onEscapeKeyDown={(event) => {
          if (write.isLoading) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (write.isLoading) event.preventDefault();
        }}
        buttons={
          <Button
            type="submit"
            form={formId}
            variant={current ? 'default' : 'submit'}
            disabled={write.isLoading}
            aria-live="polite"
            aria-label={localize(write.isLoading ? 'com_ui_saving' : label)}
          >
            {write.isLoading ? <Spinner className="size-4" /> : localize(label)}
          </Button>
        }
      />
    </OGDialog>
  );
}

export function ActionKey({
  action,
  onSave,
  onRemove,
}: {
  action: CatalogActionSummary;
  onSave?: () => void;
  onRemove?: () => void;
}) {
  const localize = useLocalize();
  const write = useActionWrite();
  const keyId = useId();
  const [result, setResult] = useState<'saved' | 'error'>();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const key = String(new FormData(form).get('key') ?? '');
    try {
      await write.mutateAsync({
        type: 'connect',
        id: action.id,
        credential: { key, version: action.version },
      });
      form.reset();
      setResult('saved');
      onSave?.();
    } catch {
      setResult('error');
    } finally {
      write.reset();
    }
  };
  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className={field}>
        <Label htmlFor={keyId}>{localize('com_ui_action_key')}</Label>
        <Input
          id={keyId}
          name="key"
          type="password"
          autoComplete="new-password"
          maxLength={4096}
          required
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={write.isLoading}>
          {localize('com_ui_save')}
        </Button>
        {action.configured && (
          <Button
            type="button"
            variant="outline"
            disabled={write.isLoading}
            onClick={() => {
              void write
                .mutateAsync({ type: 'disconnect', id: action.id })
                .then(
                  () => {
                    setResult('saved');
                    onRemove?.();
                  },
                  () => setResult('error'),
                )
                .finally(write.reset);
            }}
          >
            {localize('com_ui_action_remove_key')}
          </Button>
        )}
      </div>
      {result === 'saved' && <p role="status">{localize('com_ui_action_key_saved')}</p>}
      {result === 'error' && <p role="alert">{localize('com_ui_action_write_error')}</p>}
    </form>
  );
}

export function ActionKeyDialog({
  action,
  trigger,
  onClose,
  onSave,
  onRemove,
}: {
  action: CatalogActionSummary;
  trigger?: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSave?: () => void;
  onRemove?: () => void;
}) {
  const localize = useLocalize();
  return (
    <OGDialog
      open
      triggerRef={trigger}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <OGDialogContent>
        <OGDialogTitle>{action.name}</OGDialogTitle>
        <OGDialogDescription>{localize('com_ui_action_user_key_help')}</OGDialogDescription>
        <ActionKey action={action} onSave={onSave} onRemove={onRemove} />
      </OGDialogContent>
    </OGDialog>
  );
}

function ActionPublicationPanel({
  action,
  search,
  created,
}: {
  action: CatalogAction;
  search?: string;
  created: boolean;
}) {
  const detail = useActionDetail(created ? action.id : undefined);
  const current = detail.data && detail.data.version >= action.version ? detail.data : action;
  return <ActionPublication action={current} search={search} canSubmit />;
}

export function ActionPublication({
  action,
  search,
  canSubmit,
}: {
  action: CatalogAction;
  search?: string;
  canSubmit?: boolean;
}) {
  const localize = useLocalize();
  const write = useActionWrite();
  return (
    <section className="grid gap-3">
      <h3 className="font-semibold">{localize('com_ui_action_publication')}</h3>
      {action.request && <p role="status">{localize('com_ui_action_pending')}</p>}
      {action.reason && (
        <p>
          {localize('com_ui_action_rejected')} {action.reason}
        </p>
      )}
      {action.published && (
        <Link className="underline" to={{ pathname: actionPath(action.published), search }}>
          {localize('com_ui_action_published')}
        </Link>
      )}
      <div className="flex flex-wrap gap-2">
        {canSubmit && (
          <Button
            type="button"
            disabled={write.isLoading}
            onClick={() =>
              action.request
                ? write.mutate({ type: 'withdraw', id: action.id, review: action.request })
                : write.mutate({ type: 'submit', id: action.id, version: action.version })
            }
          >
            {localize(action.request ? 'com_ui_action_withdraw' : 'com_ui_action_submit')}
          </Button>
        )}
        {action.published && (
          <OGDialog>
            <OGDialogTrigger asChild>
              <Button type="button" variant="outline" disabled={write.isLoading}>
                {localize('com_ui_action_unpublish')}
              </Button>
            </OGDialogTrigger>
            <OGDialogTemplate
              title={localize('com_ui_action_unpublish')}
              main={<p>{localize('com_ui_action_unpublish_help')}</p>}
              selection={{
                selectHandler: () => write.mutate({ type: 'unpublish', id: action.id }),
                selectText: localize('com_ui_action_unpublish'),
              }}
            />
          </OGDialog>
        )}
      </div>
      {write.isError && <p role="alert">{localize('com_ui_action_write_error')}</p>}
    </section>
  );
}
