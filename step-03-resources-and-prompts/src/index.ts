import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.js";

export interface Env {
  NOTES: KVNamespace;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response(
        'Remote MCP Server ("notes-server") is running at /mcp',
        { status: 200, headers: { "Content-Type": "text/plain" } }
      );
    }

    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      const handler = createMcpHandler(() => createServer(env));
      return handler.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
