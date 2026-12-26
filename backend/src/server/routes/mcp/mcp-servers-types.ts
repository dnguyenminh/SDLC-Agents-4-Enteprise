/**
 * Shared types for the SA4E-215 MCP server routes.
 */

/** Authenticated sa4e user (from requireSa4eUser). */
export type Sa4eUser = { userId: string; username: string };

/** The POST body fields used to create an MCP server row. */
export interface CreateServerInput {
  projectId?: any;
  name: any;
  transportType: any;
  url?: any;
  command?: any;
  args?: any;
  env?: any;
  disabled?: any;
  autoApprove?: any;
  tools?: any;
}
