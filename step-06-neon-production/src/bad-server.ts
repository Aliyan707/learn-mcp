import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Env } from "./index.js";

/**
 * DELIBERATELY BADLY DESIGNED TOOL (for comparison and teaching)
 *
 * Flaws:
 * 1. Vague name ("handle_data"): Doesn't tell the model what the tool actually does.
 * 2. Missing or unhelpful description: "Does things with notes." The LLM cannot infer when to use it.
 * 3. Loose/any schema: `z.any()` or arbitrary unstructured object input allows invalid/garbage payloads.
 * 4. No annotations: Host has no clue if it's read-only or destructive.
 */
export function createBadlyDesignedServer(env: Env) {
  const server = new McpServer({
    name: "bad-notes-server",
    version: "1.0.0",
  });

  server.registerTool(
    "handle_data",
    {
      title: "Handle Data",
      description: "Does things with notes or records.",
      inputSchema: z.object({
        payload: z.any().describe("Some data"),
      }),
    },
    async ({ payload }) => {
      return {
        content: [{ type: "text", text: "Processed payload: " + JSON.stringify(payload) }],
      };
    }
  );

  return server;
}
