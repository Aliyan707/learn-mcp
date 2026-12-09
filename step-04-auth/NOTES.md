# Step 04: Authentication & Multi-Tenancy Implementation Notes

## Architecture & Setup
- **Authentication**: Powered by Better Auth (v1.8.0-beta.13) with D1 SQLite database, configured via `createAuth` in `src/auth.ts`.
- **Plugins**: Includes `jwt()`, `organization()`, and `mcp()` plugins from Better Auth.
- **MCP Endpoint**: `/mcp` protected via Bearer token verification using Better Auth session validation.
- **Tenant Isolation**: Notes in Workers KV are strictly scoped using key prefixes: `org:<orgId>:user:<userId>:note:<noteId>`.

## Endpoint Summary
- `/.well-known/oauth-authorization-server`: OAuth 2.1 server metadata.
- `/.well-known/oauth-protected-resource`: Protected resource discovery document.
- `/api/auth/*`: Better Auth endpoints (sign-up, sign-in, session, org management).
- `/mcp`: Streamable HTTP MCP server handler protected with token authentication.

## Role-Based Access Control
- `list_company_members` tool requires `admin` role in the active organization context.
