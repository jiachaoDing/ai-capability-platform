import type { MCPOptions, MCPPublicationStatus } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';
import type { Tone } from './Pill';

/** How the publisher reads each publication state of an original they made. */
export const publication: Record<MCPPublicationStatus, { label: TranslationKeys; tone: Tone }> = {
  unpublished: { label: 'com_ui_hub_status_draft', tone: 'neutral' },
  pending: { label: 'com_ui_hub_status_pending', tone: 'info' },
  approved: { label: 'com_ui_hub_status_published', tone: 'success' },
  rejected: { label: 'com_ui_hub_status_rejected', tone: 'warning' },
};

type Access = Partial<
  Pick<MCPOptions, 'apiKey' | 'oauth' | 'customUserVars' | 'requiresOAuth'>
>;

/** What a person has to provide before the capability works for them. */
export function access(config: Access): TranslationKeys {
  if (config.requiresOAuth || config.oauth) {
    return 'com_ui_hub_access_oauth';
  }
  if (config.apiKey?.source === 'user') {
    return 'com_ui_hub_access_user_key';
  }
  if (Object.keys(config.customUserVars ?? {}).length > 0) {
    return 'com_ui_hub_access_user_vars';
  }
  if (config.apiKey) {
    return 'com_ui_hub_access_platform';
  }
  return 'com_ui_hub_access_none';
}

export function transport(type?: string): TranslationKeys {
  return type === 'sse' ? 'com_ui_mcp_type_sse' : 'com_ui_mcp_type_streamable_http';
}

const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function date(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : format.format(parsed);
}
