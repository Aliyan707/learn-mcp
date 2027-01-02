// Eagerly initialize zod before @modelcontextprotocol/core's top-level code
// runs, so ZodLazy (and other constructors) are defined first.
import "./init-zod";

import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.js";
import { createAuth } from "./auth";
import { getMigrations } from "better-auth/db/migration";
import type { D1Database } from "@cloudflare/workers-types";

export interface Env {
  NOTES: KVNamespace;
  DB: D1Database;
  MIGRATION_TOKEN?: string;
  BETTER_AUTH_URL?: string;
  ENVIRONMENT?: string;
}

// Lazily initialize Better Auth and the MCP handler inside request scope
// to prevent "Disallowed operation called within global scope" errors
// when Better Auth attempts database seeding/queries during module loading.
//
// NOTE: auth and mcpHandler are created fresh per request (not cached) because
// Better Auth creates request-scoped promises internally. Caching the instance
// across requests causes "handle_cross_request_promise_resolution" errors where
// a promise from one request tries to settle during a different request.
function getAuthAndHandler(workerEnv: Env) {
  const auth = createAuth(workerEnv.DB as unknown as D1Database);
  const mcpHandler = createMcpHandler(
    () => createServer(workerEnv, undefined, auth)
  );
  return { auth, mcpHandler };
}

export default {
  async fetch(request: Request, workerEnv: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response(
        'Remote MCP Server ("notes-server") is running at /mcp',
        { status: 200, headers: { "Content-Type": "text/plain" } }
      );
    }

    const { auth, mcpHandler } = getAuthAndHandler(workerEnv);

    if (url.pathname === "/mcp") {
      return mcpHandler(request, workerEnv, ctx);
    }

    // Temporary migration PREVIEW endpoint (remove after migration is complete)
    // Local-development only — blocked in production.
    if (url.pathname === "/__migrate" && request.method === "POST") {
      // Local-development-only guard: require ENVIRONMENT=development
      if (workerEnv.ENVIRONMENT !== "development") {
        return new Response("Migration endpoint disabled in production", { status: 403 });
      }

      const authHeader = request.headers.get("Authorization");
      const expectedToken = workerEnv.MIGRATION_TOKEN;

      if (!expectedToken || authHeader !== `Bearer ${expectedToken}`) {
        return new Response("Unauthorized", { status: 401 });
      }

      const { auth } = getAuthAndHandler(workerEnv);
      const { toBeCreated, toBeAdded, toBeAddedIndexes, unsafeChanges, schemaProblems } =
        await getMigrations(auth.options);

      return new Response(
        JSON.stringify({ toBeCreated, toBeAdded, toBeAddedIndexes, unsafeChanges, schemaProblems }, null, 2),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // Better Auth routes: /auth/sign-in, /auth/callback, /auth/me, etc.
    // Better Auth handles these internally via its MCP integration.
    // We delegate to Better Auth's fetch handler for /auth/* paths.
    if (url.pathname.startsWith("/auth/")) {
      return auth.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
