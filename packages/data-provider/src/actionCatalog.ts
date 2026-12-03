import type { AuthorizationTypeEnum } from './types/agents';
import { actionDelimiter } from './types/tools';

export type CatalogActionAuth = 'none' | 'author' | 'user';

export interface CatalogActionDefinition {
  name: string;
  description: string;
  spec: string;
  url: string;
  auth: CatalogActionAuth;
  scheme?: AuthorizationTypeEnum;
  header?: string;
  operations: string[];
}

export interface CatalogAction extends CatalogActionDefinition {
  id: string;
  private: boolean;
  configured: boolean;
  version: number;
  status?: 'draft' | 'pending' | 'approved' | 'rejected';
  reason?: string;
  published?: string;
  request?: string;
}

export type CatalogActionSummary = Omit<CatalogAction, 'spec'>;
export type CatalogActionDecision = { approve: true } | { approve: false; reason: string };

export interface CatalogActionInput {
  name: string;
  description: string;
  spec: string;
  auth: CatalogActionAuth;
  scheme?: AuthorizationTypeEnum;
  header?: string;
  key?: string;
  version?: number;
}

export interface CatalogActionReview extends CatalogActionDefinition {
  id: string;
  request: string;
  author: string;
  submittedAt: string;
}

export function catalogActionTool(id: string, operation: string): string {
  const suffix = `${actionDelimiter}hub_${id}`;
  return `${operation.replace(/---/g, '_').slice(0, 64 - suffix.length)}${suffix}`;
}

export function isReservedActionHeader(name: string): boolean {
  return /^(?:host|connection|cookie|content-type|content-length|expect|keep-alive|upgrade|transfer-encoding|trailer|te|proxy-.+|forwarded|x-forwarded-.+)$/i.test(
    name,
  );
}

export function catalogActionId(tool: string): string | undefined {
  const marker = `${actionDelimiter}hub_`;
  const index = tool.lastIndexOf(marker);
  if (index < 0) return;
  const id = tool.slice(index + marker.length);
  return /^[dp][0-9a-f]{24}$/.test(id) ? id : undefined;
}

export function setCatalogActionTools(
  tools: string[],
  id: string,
  operations: string[] = [],
): string[] {
  return [
    ...tools.filter((tool) => catalogActionId(tool) !== id),
    ...operations.map((operation) => catalogActionTool(id, operation)),
  ];
}
