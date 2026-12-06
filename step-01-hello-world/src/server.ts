import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function createServer() {
  const server = new McpServer({
    name: "hello-world-server",
    version: "1.0.0",
  });

  server.registerTool(
    "greet",
    {
      title: "Greets the user",
      description: "Greets the user",
      inputSchema: z.object({
        name: z.string().describe("The name of the person to greet"),
      }),
    },
    async ({ name }) => ({
      content: [{ type: "text", text: `Hello, ${name}!` }],
    })
  );

  server.registerTool(
    "get_time",
    {
      title: "Returns the current time",
      description: "Returns the current time",
      inputSchema: z.object({
        timezone: z
          .string()
          .optional()
          .describe("IANA timezone, e.g. UTC or America/New_York"),
      }),
    },
    async ({ timezone }) => {
      const tz = timezone ?? "Asia/Karachi";
      let time: string;
      try {
        time = new Date().toLocaleTimeString("en-US", {
          timeZone: tz,
        });
      } catch {
        return {
          content: [
            {
              type: "text",
              text: `Invalid timezone: ${timezone ?? "undefined"}. Use an IANA timezone like UTC, Asia/Karachi, or America/New_York.`,
            },
          ],
          isError: true,
        };
      }
      return {
        content: [{ type: "text", text: `The current time is ${time} (${tz})` }],
      };
    }
  );

  return server;
}
