import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.js";

const handler = createMcpHandler(createServer);

export default {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response(
        'Remote MCP Server ("hello-world-server") is running at /mcp',
        { status: 200, headers: { "Content-Type": "text/plain" } }
      );
    }

    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      return handler.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
