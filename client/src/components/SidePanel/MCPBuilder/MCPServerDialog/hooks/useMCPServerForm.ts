import { useEffect, useMemo, useCallback, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useToastContext } from '@librechat/client';
import { MCPListingSchema } from 'librechat-data-provider';
import type {
  MCPServerCreateParams,
  MCPServerDBObjectResponse,
  TokenExchangeMethodEnum,
} from 'librechat-data-provider';
import type { FieldErrors, FieldPath } from 'react-hook-form';
import type { MCPServerDefinition } from '~/hooks';
import {
  useCreateMCPServerMutation,
  useUpdateMCPServerMutation,
  useDeleteMCPServerMutation,
} from '~/data-provider/MCP';
import { extractServerNameFromUrl, isValidUrl, normalizeUrl } from '../utils/urlUtils';
import { getMCPServerErrorMessage } from '../utils/error';
import { getOAuthConfig } from '../utils/oauth';
import { useLocalize } from '~/hooks';

// Auth type enum
export enum AuthTypeEnum {
  None = 'none',
  ServiceHttp = 'service_http',
  OAuth = 'oauth',
  OBO = 'obo',
}

// Authorization type enum
export enum AuthorizationTypeEnum {
  Basic = 'basic',
  Bearer = 'bearer',
  Custom = 'custom',
}

// Auth configuration interface
export interface AuthConfig {
  auth_type: AuthTypeEnum;
  api_key?: string;
  api_key_source?: 'admin' | 'user';
  api_key_authorization_type?: AuthorizationTypeEnum;
  api_key_custom_header?: string;
  oauth_client_id?: string;
  oauth_client_secret?: string;
  oauth_authorization_url?: string;
  oauth_token_url?: string;
  oauth_scope?: string;
  oauth_token_exchange_method?: TokenExchangeMethodEnum;
  obo_scopes?: string;
  server_id?: string;
}

// Form data interface
export interface MCPServerFormData {
  title: string;
  description?: string;
  icon?: string;
  overview: string;
  useCases: { text: string }[];
  examples: { text: string }[];
  externalAccess: boolean;
  url: string;
  type: 'streamable-http' | 'sse';
  auth: AuthConfig;
  trust: boolean;
}

interface UseMCPServerFormProps {
  server?: MCPServerDefinition | null;
  /** Panel to open on, such as `publishing` when the caller came to manage a listing. */
  tab?: string;
  onSuccess?: (server: MCPServerDBObjectResponse, isOAuth: boolean) => void;
  onClose?: () => void;
}

function externalAuthentication(
  auth: AuthConfig,
  detectedOAuth: boolean,
  localize: ReturnType<typeof useLocalize>,
): string {
  if (auth.auth_type === AuthTypeEnum.ServiceHttp) {
    switch (auth.api_key_authorization_type) {
      case AuthorizationTypeEnum.Basic:
        return localize('com_ui_hub_external_auth_basic');
      case AuthorizationTypeEnum.Custom: {
        const header = auth.api_key_custom_header || 'X-Api-Key';
        return /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(header)
          ? localize('com_ui_hub_external_auth_header', { header })
          : localize('com_ui_hub_external_auth_custom');
      }
      default:
        return localize('com_ui_hub_external_auth_bearer');
    }
  }
  if (auth.auth_type === AuthTypeEnum.OAuth || detectedOAuth) {
    return localize('com_ui_hub_external_auth_oauth');
  }
  return localize('com_ui_hub_external_auth_provider');
}

export function useMCPServerForm({ server, tab: initial, onSuccess, onClose }: UseMCPServerFormProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  // Mutations
  const createMutation = useCreateMCPServerMutation();
  const updateMutation = useUpdateMCPServerMutation();
  const deleteMutation = useDeleteMCPServerMutation();

  // State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [tab, setTab] = useState(
    initial === 'connection' || initial === 'publishing' ? initial : 'general',
  );

  // Check if editing existing server
  const isEditMode = !!server;

  // Default form values
  const defaultValues = useMemo<MCPServerFormData>(() => {
    if (server) {
      let authType = AuthTypeEnum.None;
      if ('obo' in server.config && server.config.obo) {
        authType = AuthTypeEnum.OBO;
      } else if (server.config.oauth) {
        authType = AuthTypeEnum.OAuth;
      } else if ('apiKey' in server.config && server.config.apiKey) {
        authType = AuthTypeEnum.ServiceHttp;
      }

      const apiKeyConfig = 'apiKey' in server.config ? server.config.apiKey : undefined;

      return {
        title: server.config.title || '',
        description: server.config.description || '',
        url: 'url' in server.config ? server.config.url : '',
        type: (server.config.type as 'streamable-http' | 'sse') || 'streamable-http',
        icon: server.config.iconPath || '',
        overview: server.config.listing?.overview ?? '',
        useCases: server.config.listing?.useCases?.map((text) => ({ text })) ?? [],
        examples: server.config.listing?.examples?.map((text) => ({ text })) ?? [],
        externalAccess: Boolean(server.config.listing?.integration),
        auth: {
          auth_type: authType,
          api_key: '', // Never pre-fill secrets
          api_key_source: (apiKeyConfig?.source as 'admin' | 'user') || 'admin',
          api_key_authorization_type:
            (apiKeyConfig?.authorization_type as AuthorizationTypeEnum) ||
            AuthorizationTypeEnum.Bearer,
          api_key_custom_header: apiKeyConfig?.custom_header || '',
          oauth_client_id: server.config.oauth?.client_id || '',
          oauth_client_secret: '', // Never pre-fill secrets
          oauth_authorization_url: server.config.oauth?.authorization_url || '',
          oauth_token_url: server.config.oauth?.token_url || '',
          oauth_scope: server.config.oauth?.scope || '',
          oauth_token_exchange_method: server.config.oauth?.token_exchange_method,
          obo_scopes: 'obo' in server.config && server.config.obo ? server.config.obo.scopes : '',
          server_id: server.serverName,
        },
        trust: true, // Pre-checked for existing servers
      };
    }

    return {
      title: '',
      description: '',
      url: '',
      type: 'streamable-http',
      icon: '',
      overview: '',
      useCases: [],
      examples: [],
      externalAccess: false,
      auth: {
        auth_type: AuthTypeEnum.None,
        api_key: '',
        api_key_source: 'admin',
        api_key_authorization_type: AuthorizationTypeEnum.Bearer,
        api_key_custom_header: '',
        oauth_client_id: '',
        oauth_client_secret: '',
        oauth_authorization_url: '',
        oauth_token_url: '',
        oauth_scope: '',
        oauth_token_exchange_method: undefined,
        obo_scopes: '',
      },
      trust: false,
    };
  }, [server]);

  // Form instance
  const methods = useForm<MCPServerFormData>({
    defaultValues,
    mode: 'onChange',
  });

  const { reset, watch, setValue, getValues } = methods;

  // Watch URL for auto-fill
  const watchedUrl = watch('url');

  // Auto-fill title from URL when title is empty
  const handleUrlChange = useCallback(
    (url: string) => {
      const currentTitle = getValues('title');
      if (!currentTitle && url) {
        const normalizedUrl = normalizeUrl(url);
        if (isValidUrl(normalizedUrl)) {
          const suggestedName = extractServerNameFromUrl(normalizedUrl);
          if (suggestedName) {
            setValue('title', suggestedName, { shouldValidate: true });
          }
        }
      }
    },
    [getValues, setValue],
  );

  // Watch for URL changes
  useEffect(() => {
    handleUrlChange(watchedUrl);
  }, [watchedUrl, handleUrlChange]);

  // Reset form when dialog opens
  const resetForm = useCallback(() => {
    reset(defaultValues);
  }, [reset, defaultValues]);

  const focusField = (field: FieldPath<MCPServerFormData>, panel: string) => {
    setTab(panel);
    requestAnimationFrame(() => methods.setFocus(field));
  };

  const validatePublishing = (missing?: string[]) => {
    const { description, overview } = getValues();
    const fields = missing ?? [
      ...(!description?.trim() ? ['description'] : []),
      ...(!overview.trim() ? ['overview'] : []),
    ];
    for (const field of ['description', 'overview'] as const) {
      if (fields.includes(field)) {
        methods.setError(field, {
          type: 'required',
          message: localize('com_ui_hub_publish_required'),
        });
      }
    }
    if (fields.includes('description') || fields.includes('overview')) {
      focusField(fields.includes('description') ? 'description' : 'overview', 'general');
      return false;
    }
    return true;
  };

  const focusInvalid = (errors: FieldErrors<MCPServerFormData>) => {
    if (errors.title) focusField('title', 'general');
    else if (errors.url) focusField('url', 'connection');
    else if (errors.trust) focusField('trust', 'connection');
    else if (errors.auth) setTab('connection');
  };

  // Handle form submission
  const onSubmit = methods.handleSubmit(async (formData: MCPServerFormData) => {
    const url = normalizeUrl(formData.url);
    const sameEndpoint =
      url === normalizeUrl(defaultValues.url) && formData.type === defaultValues.type;
    const { auth } = formData;
    const sameAuth =
      auth.auth_type === defaultValues.auth.auth_type &&
      auth.api_key_authorization_type === defaultValues.auth.api_key_authorization_type &&
      auth.api_key_custom_header === defaultValues.auth.api_key_custom_header;
    const existing = server?.config.listing?.integration;
    // Preserve prior public endpoints and onboarding instructions when the connection stays the same.
    const integration =
      sameEndpoint && sameAuth && existing
        ? existing
        : {
            url,
            transport: formData.type,
            authentication: externalAuthentication(
              auth,
              sameEndpoint && Boolean(server?.config.requiresOAuth),
              localize,
            ),
          };
    const listing = MCPListingSchema.safeParse({
      overview: formData.overview,
      useCases: formData.useCases.map(({ text }) => text.trim()).filter(Boolean),
      examples: formData.examples.map(({ text }) => text.trim()).filter(Boolean),
      ...(formData.externalAccess && { integration }),
    });
    if (!listing.success) {
      if (listing.error.issues.some(({ path }) => path[0] === 'integration')) {
        methods.setError('url', {
          type: 'validate',
          message: localize('com_ui_hub_public_url_invalid'),
        });
        focusField('url', 'connection');
      } else {
        setTab('general');
        showToast({ message: localize('com_ui_hub_listing_invalid'), status: 'error' });
      }
      return;
    }
    setIsSubmitting(true);
    try {
      const config: Record<string, unknown> = {
        type: formData.type,
        url,
        title: formData.title,
        listing: listing.data,
        ...(formData.description && { description: formData.description }),
        ...(formData.icon && { iconPath: formData.icon }),
      };

      // Add OAuth configuration
      const oauthConfig = getOAuthConfig(formData.auth);
      if (oauthConfig) {
        config.oauth = oauthConfig;
      }

      // Add API Key configuration
      if (formData.auth.auth_type === AuthTypeEnum.ServiceHttp) {
        const source = formData.auth.api_key_source || 'admin';
        const authorizationType = formData.auth.api_key_authorization_type || 'bearer';

        config.apiKey = {
          source,
          authorization_type: authorizationType,
          ...(source === 'admin' && formData.auth.api_key && { key: formData.auth.api_key }),
          ...(authorizationType === 'custom' &&
            formData.auth.api_key_custom_header && {
              custom_header: formData.auth.api_key_custom_header,
            }),
        };
      }

      if (formData.auth.auth_type === AuthTypeEnum.OBO && formData.auth.obo_scopes) {
        config.obo = { scopes: formData.auth.obo_scopes };
      }

      const params: MCPServerCreateParams = { config };

      const result = server
        ? await updateMutation.mutateAsync({ serverName: server.serverName, data: params })
        : await createMutation.mutateAsync(params);

      showToast({
        message: server
          ? localize('com_ui_mcp_server_updated')
          : localize('com_ui_mcp_server_created'),
        status: 'success',
      });

      const isOAuth = formData.auth.auth_type === AuthTypeEnum.OAuth;
      onSuccess?.(result, isOAuth && !server);
    } catch (error: unknown) {
      let errorMessage = localize('com_ui_error');

      if (error && typeof error === 'object' && 'response' in error) {
        const axiosError = error as { response?: { data?: { error?: string } } };
        const errorCode = axiosError.response?.data?.error;
        if (errorCode) {
          errorMessage = getMCPServerErrorMessage(errorCode, localize);
        }
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }

      showToast({
        message: errorMessage,
        status: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  }, focusInvalid);

  // Handle delete
  const handleDelete = useCallback(async () => {
    if (!server) {
      return;
    }

    setIsDeleting(true);
    try {
      await deleteMutation.mutateAsync(server.serverName);

      showToast({
        message: localize('com_ui_mcp_server_deleted'),
        status: 'success',
      });

      onClose?.();
    } catch (error: unknown) {
      let errorMessage = localize('com_ui_error');

      if (error && typeof error === 'object' && 'response' in error) {
        const axiosError = error as { response?: { data?: { error?: string } } };
        if (axiosError.response?.data?.error) {
          errorMessage = axiosError.response.data.error;
        }
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }

      showToast({
        message: errorMessage,
        status: 'error',
      });
    } finally {
      setIsDeleting(false);
    }
  }, [server, deleteMutation, showToast, localize, onClose]);

  return {
    methods,
    isEditMode,
    isSubmitting,
    isDeleting,
    onSubmit,
    handleDelete,
    resetForm,
    server,
    tab,
    setTab,
    validatePublishing,
  };
}
