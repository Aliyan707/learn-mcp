import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.js";

export interface Env {
  NOTES: KVNamespace;
}

// Created once per isolate, not per request. The handler owns the in-memory
// event bus that open subscriptions/listen streams wait on, so a notification
// can only reach those streams if every request goes through this one handler.
// It still builds a fresh McpServer for each request: no state is kept here.
const mcpHandler = createMcpHandler(() => createServer(env, mcpHandler.notify));

export default {
  async fetch(request: Request, workerEnv: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response(
        'Remote MCP Server ("notes-server") is running at /mcp',
        { status: 200, headers: { "Content-Type": "text/plain" } }
      );
    }

    if (url.pathname === "/mcp") {
      return mcpHandler(request, workerEnv, ctx);
    }

    return new Response("Not Found", { status: 404 });
  },
};
