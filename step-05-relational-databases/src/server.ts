import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Env } from "./index.js";

interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

function buildKey(orgId: string, userId: string, noteId: string): string {
  return `org:${orgId}:user:${userId}:note:${noteId}`;
}

function buildPrefix(orgId: string, userId: string): string {
  return `org:${orgId}:user:${userId}:note:`;
}

export function createServer(env: Env, userId: string, orgId: string, userRole?: string) {
  const server = new McpServer({
    name: "notes-server",
    version: "1.0.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Customer Notes",
      description: "Lists all saved customer account notes with their ID, title, and creation date. Use this when the user asks to see, browse, or find customer notes.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async () => {
      const prefix = buildPrefix(orgId, userId);
      const list = await env.NOTES.list({ prefix });
      const notes: Note[] = [];
      for (const key of list.keys) {
        const noteStr = await env.NOTES.get(key.name);
        if (noteStr) {
          try {
            const note = JSON.parse(noteStr);
            // Extract just the note ID from the full key
            const noteId = key.name.replace(prefix, "");
            notes.push({ ...note, id: noteId });
          } catch {
            // ignore malformed
          }
        }
      }
      return {
        content: [
          {
            type: "text",
            text: notes.length
              ? `Found ${notes.length} note(s).`
              : "No customer notes found.",
          },
        ],
        structuredContent: { notes, count: notes.length },
      };
    }
  );

  server.registerTool(
    "get_note",
    {
      title: "Get a Specific Note",
      description: "Retrieves the full text and details of a specific customer note by its unique ID. Use this after listing notes when the user wants full details of one note.",
      inputSchema: z.object({
        id: z.string().min(1).max(64).describe("The unique ID of the note to retrieve"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ id }) => {
      const key = buildKey(orgId, userId, id);
      const noteStr = await env.NOTES.get(key);
      if (!noteStr) {
        return {
          content: [
            {
              type: "text",
              text: `Note with id "${id}" was not found. Call list_notes first to see available IDs.`,
            },
          ],
          isError: true,
        };
      }
      const note = JSON.parse(noteStr) as Note;
      return {
        content: [
          {
            type: "text",
            text: `Note "${note.title}" (ID: ${note.id}):\n${note.content}`,
          },
        ],
        structuredContent: note,
      };
    }
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Customer Note",
      description: "Creates a new customer account note with a title and content. Use this whenever the user dictates or asks to record a note about a customer.",
      inputSchema: z.object({
        title: z.string().min(1).max(100).describe("A short, descriptive title for the note"),
        content: z.string().min(1).max(2000).describe("The full body text of the customer note"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ title, content }) => {
      const noteId = crypto.randomUUID();
      const note: Note = {
        id: noteId,
        title,
        content,
        createdAt: new Date().toISOString(),
      };
      const key = buildKey(orgId, userId, noteId);
      await env.NOTES.put(key, JSON.stringify(note));
      server.sendResourceListChanged();
      return {
        content: [
          {
            type: "text",
            text: `Successfully created note "${title}" with ID: ${noteId}`,
          },
        ],
        structuredContent: note,
      };
    }
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete Customer Note",
      description: "Permanently deletes a customer note by its unique ID. Use this only when the user explicitly asks to delete or remove a note.",
      inputSchema: z.object({
        id: z.string().min(1).max(64).describe("The unique ID of the note to delete"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
    },
    async ({ id }) => {
      const key = buildKey(orgId, userId, id);
      const noteStr = await env.NOTES.get(key);
      if (!noteStr) {
        return {
          content: [
            {
              type: "text",
              text: `Note with id "${id}" was not found and could not be deleted. Call list_notes first.`,
            },
          ],
          isError: true,
        };
      }
      await env.NOTES.delete(key);
      return {
        content: [
          {
            type: "text",
            text: `Successfully deleted note with ID: ${id}`,
          },
        ],
        structuredContent: { deletedId: id, success: true },
      };
    }
  );

  // ============================================================
  // Admin-only tool: list_company_members
  // ============================================================

  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members (Admin Only)",
      description: "Lists all members of the current organization. Only accessible by organization admins.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async () => {
      // Check if user has admin role
      if (userRole !== "admin") {
        return {
          content: [
            {
              type: "text",
              text: "Admin-only tool. Requires organization admin role.",
            },
          ],
          isError: true,
        };
      }

      // In a real implementation, this would call Better Auth's listMembers API
      // For now, return a placeholder indicating the admin check passed
      return {
        content: [
          {
            type: "text",
            text: "Admin access confirmed. In production, this would return the list of organization members via Better Auth's listMembers API.",
          },
        ],
        structuredContent: { members: [], message: "Admin role verified" },
        isError: false,
      };
    }
  );

  // ============================================================
  // Resources: note://{id} template with dynamic listing
  // ============================================================

  // Resource template for individual notes: note://{id}
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      // list callback: return all note resources for resources/list
      list: async () => {
        const prefix = buildPrefix(orgId, userId);
        const list = await env.NOTES.list({ prefix });
        const resources = [];
        for (const key of list.keys) {
          const noteStr = await env.NOTES.get(key.name);
          if (noteStr) {
            try {
              const note = JSON.parse(noteStr) as Note;
              const noteId = key.name.replace(prefix, "");
              resources.push({
                uri: `note://${noteId}`,
                name: note.title,
                mimeType: "text/plain",
                description: `Customer note created ${note.createdAt}`,
              });
            } catch {
              // ignore malformed
            }
          }
        }
        return { resources };
      },
    }),
    {
      title: "Customer Note",
      description: "A single customer account note, readable by URI",
      mimeType: "text/plain",
    },
    async (uri, { id }) => {
      const rawId = Array.isArray(id) ? id[0] : id;
      const key = buildKey(orgId, userId, rawId);
      const noteStr = await env.NOTES.get(key);
      if (!noteStr) {
        return { contents: [] };
      }
      const note = JSON.parse(noteStr) as Note;
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: note.content,
          },
        ],
      };
    }
  );

  // ============================================================
  // Prompt: summarize_notes with optional tag argument
  // ============================================================

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Customer Notes",
      description: "Generate a concise summary of all customer notes, optionally filtered by a tag.",
      argsSchema: {
        tag: z.string().optional().describe("Optional tag to filter notes by (e.g., 'urgent', 'follow-up')"),
      },
    },
    ({ tag }) => {
      const instruction = tag
        ? `Use the notes tools and resources to find all customer notes tagged "${tag}" and write a concise summary grouped by topic.`
        : `Use the notes tools and resources to find all customer notes and write a concise summary grouped by topic.`;
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: instruction,
            },
          },
        ],
      };
    }
  );

  return server;
}