import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.js";
import { createAuth, type Auth } from "./auth.js";
import type { D1Database, KVNamespace, ExecutionContext } from "@cloudflare/workers-types";

export interface Env {
  NOTES: KVNamespace;
  DB: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  NEON_DATABASE_URL?: string;
}

function getBaseURL(request: Request): string {
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const baseURL = env.BETTER_AUTH_URL || getBaseURL(request);

    // Initialize Better Auth
    const auth: Auth = createAuth(env.DB, baseURL, env.BETTER_AUTH_SECRET);

    // Handle Better Auth routes (/api/auth/*)
    if (url.pathname.startsWith("/api/auth")) {
      return auth.handler(request);
    }

    // OAuth discovery endpoints
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      const response = await auth.handler(request);
      return response;
    }

    if (url.pathname === "/.well-known/oauth-protected-resource") {
      const response = await auth.handler(request);
      return response;
    }

    // Handle MCP endpoint with authentication
    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      // Verify Bearer token for MCP requests
      const authHeader = request.headers.get("Authorization");
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return new Response("Unauthorized: Missing or invalid Bearer token", {
          status: 401,
          headers: { "WWW-Authenticate": 'Bearer resource="notes-server"' },
        });
      }

      const token = authHeader.slice(7); // Remove "Bearer " prefix

      // Validate the access token with Better Auth
      const session = await auth.api.getSession({ headers: { authorization: `Bearer ${token}` } });

      if (!session) {
        return new Response("Unauthorized: Invalid or expired token", {
          status: 401,
          headers: { "WWW-Authenticate": 'Bearer resource="notes-server", error="invalid_token"' },
        });
      }

      // Extract user and organization context from session
      const userId = session.user.id;
      const activeOrgId = session.session.activeOrganizationId;

      if (!activeOrgId) {
        return new Response("Forbidden: No active organization. Please select an organization first.", {
          status: 403,
        });
      }

      // Get the user's role in the active organization
      const memberRole = await auth.api.getActiveMemberRole({
        headers: { authorization: `Bearer ${token}` },
      });

      // Create modified env with user/org context for KV operations
      const authedEnv: Env = {
        ...env,
        NOTES: env.NOTES, // Same KV namespace, but we'll prefix keys with org:orgId:user:userId
        // Attach user context for server to use
      };

      // Attach auth context to request for server to access
      const handler = createMcpHandler(() => createServer(authedEnv, userId, activeOrgId, memberRole?.role));
      return handler.fetch(request);
    }

    if (url.pathname === "/") {
      return new Response(
        'Remote MCP Server ("notes-server") is running at /mcp',
        { status: 200, headers: { "Content-Type": "text/plain" } }
      );
    }

    return new Response("Not Found", { status: 404 });
  },
};