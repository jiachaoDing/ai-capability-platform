import { FormProvider, useWatch } from 'react-hook-form';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@librechat/client';
import type { useMCPServerForm, MCPServerFormData } from './hooks/useMCPServerForm';
import { ExternalAccess, GeneralListing } from './sections/Listing';
import ConnectionSection from './sections/ConnectionSection';
import BasicInfoSection from './sections/BasicInfoSection';
import TransportSection from './sections/TransportSection';
import { AuthTypeEnum } from './hooks/useMCPServerForm';
import ToolCatalog from '~/components/MCP/ToolCatalog';
import { useAuthContext, useLocalize } from '~/hooks';
import TrustSection from './sections/TrustSection';
import AuthSection from './sections/AuthSection';
import Connect from '~/components/MCP/Connect';
import { tabList, tabTrigger } from '~/components/CapabilityHub/tabs';
import Publication from './Publication';
import { useHasAccess } from '~/hooks';

const panel = 'mt-0 rounded-none px-0 pt-5 pb-1 data-[state=inactive]:hidden';

interface MCPServerFormProps {
  formHook: ReturnType<typeof useMCPServerForm>;
}

export default function MCPServerForm({ formHook }: MCPServerFormProps) {
  const { methods, isEditMode, server, tab, setTab, validatePublishing } = formHook;
  const { user } = useAuthContext();
  const localize = useLocalize();

  const canConfigureObo = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.CONFIGURE_OBO,
  });

  /**
   * Lockdown applies when a user without CONFIGURE_OBO opens an OBO server in
   * edit mode. Mirrors the backend allowlist policy: every field outside title,
   * description, and iconPath is read-only (URL, transport, auth, trust). Any
   * other change would let the user redirect OBO tokens to an arbitrary endpoint.
   */
  const authType = useWatch<MCPServerFormData, 'auth.auth_type'>({
    control: methods.control,
    name: 'auth.auth_type',
  });
  const isOboLockedReadOnly = isEditMode && authType === AuthTypeEnum.OBO && !canConfigureObo;
  const { dirtyFields, isDirty } = methods.formState;
  const connectionDirty = Boolean(
    dirtyFields.url || dirtyFields.type || dirtyFields.trust || dirtyFields.auth,
  );

  return (
    <FormProvider {...methods}>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className={tabList} aria-label={localize('com_ui_hub_editor')}>
          <TabsTrigger value="general" className={tabTrigger}>
            {localize('com_ui_hub_general')}
          </TabsTrigger>
          <TabsTrigger value="connection" className={tabTrigger}>
            {localize('com_ui_hub_connection')}
          </TabsTrigger>
          <TabsTrigger value="publishing" className={tabTrigger}>
            {localize('com_ui_hub_publishing')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="general" forceMount className={panel}>
          <div className="space-y-4">
            <BasicInfoSection />
            <GeneralListing />
          </div>
        </TabsContent>
        <TabsContent value="connection" forceMount className={panel}>
          <div className="space-y-4">
            {/* `display: contents` would drop the margin `space-y-4` puts on this fieldset,
            collapsing the gap above the first section to zero */}
            <fieldset
              disabled={isOboLockedReadOnly}
              className="space-y-4"
              aria-disabled={isOboLockedReadOnly}
            >
              <ConnectionSection />

              <TransportSection />

              <AuthSection isEditMode={isEditMode} serverName={server?.serverName} />

              <TrustSection />
            </fieldset>
            <ExternalAccess />
            {tab === 'connection' && (
              <div className="border-border-light space-y-3 border-t pt-4">
                <h3 className="text-sm font-semibold">{localize('com_ui_hub_connection_test')}</h3>
                {server && !connectionDirty ? (
                  <>
                    <Connect server={server.serverName} label="com_ui_hub_connection_test" />
                    <ToolCatalog
                      server={server.serverName}
                      needsConnection={Boolean(server.config.oauth || server.config.apiKey)}
                      deferred={server.requestScoped}
                    />
                  </>
                ) : (
                  <p className="text-text-secondary text-sm">
                    {localize('com_ui_hub_save_before_test')}
                  </p>
                )}
              </div>
            )}
          </div>
        </TabsContent>
        <TabsContent value="publishing" forceMount className={panel}>
          <div className="space-y-4">
            {tab === 'publishing' &&
              (server?.dbId && user?.id ? (
                <Publication
                  key={server.dbId}
                  source={server.dbId}
                  user={user.id}
                  showStatus
                  dirty={isDirty}
                  validate={validatePublishing}
                />
              ) : (
                <p className="text-text-secondary text-sm">
                  {localize('com_ui_hub_save_before_publish')}
                </p>
              ))}
          </div>
        </TabsContent>
      </Tabs>
    </FormProvider>
  );
}
