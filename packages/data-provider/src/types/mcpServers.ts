import type { MCPListing, MCPOptions, MCPServerUserInput } from '../mcp';

/**
 * Origin of the MCP definition. YAML and Config overrides are operator-defined,
 * user entries use sandboxed placeholder resolution, and Agent Plugin entries
 * keep placeholders literal. Preserve this tag when storing a config.
 */
export type MCPServerSource = 'yaml' | 'config' | 'user' | 'plugin';

/**
 * Base MCP Server interface
 * Core structure shared between API and database layers
 */
export interface IMCPServerDB {
  _id?: string; // MongoDB ObjectId (used for ACL/permissions)
  serverName: string;
  config: MCPOptions;
  author?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * User-managed MCP Server (standalone, not attached to agent)
 * API type for frontend/backend communication
 * Similar to Agent type - includes populated author fields
 */
export type MCPServerDB = IMCPServerDB;

/**
 * Parameters for creating a new user-managed MCP server
 * Note: Only UI-editable fields are allowed (excludes server-managed fields)
 */
export type MCPServerCreateParams = {
  config: MCPServerUserInput; // UI fields only (title, description, url, oauth, iconPath)
};

/**
 * Parameters for updating an existing user-managed MCP server
 * Note: Only UI-editable fields are allowed (excludes server-managed fields)
 */
export type MCPServerUpdateParams = {
  config?: MCPServerUserInput; // UI fields only (title, description, url, oauth, iconPath)
};

/**
 * Response for MCP server list endpoint
 */
export type MCPServerDBObjectResponse = {
  dbId?: string;
  source?: MCPServerSource;
  /** Creator of a DB-backed MCP server. */
  author?: string;
  serverName: string;
  /** Inspection/configuration revision of this server definition. */
  updatedAt?: number;
  /** True if access is only via agent (not directly shared with user) */
  consumeOnly?: boolean;
  /** True when chat request fields are required before the server can connect. */
  requestScoped?: boolean;
} & MCPOptions;

export type MCPServersListResponse = Record<string, MCPServerDBObjectResponse>;

export type MCPReinitializeFailureReason =
  | 'unreachable'
  | 'missing_custom_user_vars'
  | 'oauth_required'
  | 'initialization_failed';

export interface MCPReinitializeResponse {
  /** Revision of the resolved configuration used by this Connect operation. */
  configurationUpdatedAt?: number;
  /** Credential/catalog generation invalidated by this Connect request. */
  authorizationGeneration?: string;
  success: boolean;
  message: string;
  serverName: string;
  oauthRequired?: boolean;
  oauthUrl?: string | null;
  /** Shared OAuth attempt identifier used to poll durable flow state. */
  flowId?: string;
  /** Remaining OAuth completion window for this attempt, in milliseconds. */
  oauthTimeout?: number;
  failureReason?: MCPReinitializeFailureReason;
  missingUserVars?: string[];
  /** True when the server uses request-scoped placeholders and the connection
   *  was deferred to the next chat turn (tools are not enumerable up front). */
  connectionDeferred?: boolean;
}

export interface MCPOAuthStatusResponse {
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  completed: boolean;
  failed: boolean;
  error?: string;
}
export interface MCPPublicationResponse {
  pending: { id: string; submittedAt: string } | null;
  review?: { status: 'approved' | 'rejected'; reason?: string };
  /** `serverName` is the live platform listing, so its owner can open it. */
  published?: { version: number; serverName?: string };
}

export const mcpReviewStatuses = ['pending', 'approved', 'rejected'] as const;
export type MCPReviewStatus = (typeof mcpReviewStatuses)[number];
export type MCPPublicationStatus = MCPReviewStatus | 'unpublished';

export interface MCPPublicationCatalog {
  listed: string[];
  originals: Record<string, MCPPublicationStatus>;
  entries?: Record<
    string,
    { publisherName?: string; title?: string; description?: string; listing?: MCPListing }
  >;
}
export const MCP_REVIEW_REASON_LIMIT = 1000;

export type MCPReviewDecision = { status: 'approved' } | { status: 'rejected'; reason?: string };

export interface MCPReviewEntry {
  id: string;
  publisher: string;
  publisherName?: string;
  serverName: string;
  title?: string;
  description?: string;
  status: MCPReviewStatus;
  submittedAt: string;
  version?: number;
}

export interface MCPReviewDetail extends MCPReviewEntry {
  config: MCPOptions;
  reviewer?: string;
  reviewerName?: string;
  /** Live version an undecided or rejected submission would replace; absent for a first listing. */
  replaces?: number;
  reviewedAt?: string;
  reason?: string;
  platform?: { id: string; serverName: string };
}

export interface MCPReviewList {
  entries: MCPReviewEntry[];
  after: string | null;
  pendingCount: number;
}
