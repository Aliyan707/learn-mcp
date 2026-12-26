import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Env } from "./index.js";

interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export function createServer(env: Env) {
  const server = new McpServer({
    name: "notes-server",
    version: "1.0.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Customer Notes",
      description:
        "Lists all saved customer account notes with their ID, title, and creation date. Use this when the user asks to see, browse, or find customer notes.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async () => {
      const list = await env.NOTES.list({ prefix: "note:" });
      const notes: Note[] = [];
      for (const key of list.keys) {
        const noteStr = await env.NOTES.get(key.name);
        if (noteStr) {
          try {
            notes.push(JSON.parse(noteStr));
          } catch {
            // ignore malformed
          }
        }
      }
      if (notes.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: "No notes found.",
            },
          ],
          structuredContent: { notes: [], count: 0 },
        };
      }
      const noteDetails = notes.map((note) => ({
        id: note.id,
        title: note.title,
        createdAt: note.createdAt,
      }));
      const detailLines = noteDetails
        .map(
          (d) => `* ${d.id} | ${d.title} | ${d.createdAt}`
        )
        .join("\n");
      return {
        content: [
          {
            type: "text",
            text: `Found ${notes.length} note(s):\n${detailLines}`,
          },
        ],
        structuredContent: { notes: noteDetails, count: notes.length },
      };
    }
  );

  server.registerTool(
    "get_note",
    {
      title: "Get a Specific Note",
      description: "Retrieves the full text and details of a specific customer note by its unique ID. Use this after listing notes when the user wants full details of one note.",
      inputSchema: z.object({
        id: z.string().min(1).max(64).describe("The unique ID of the note to retrieve (e.g., note:1024)"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ id }) => {
      const key = id.startsWith("note:") ? id : `note:${id}`;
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
      const id = crypto.randomUUID();
      const note: Note = {
        id,
        title,
        content,
        createdAt: new Date().toISOString(),
      };
      await env.NOTES.put(`note:${id}`, JSON.stringify(note));
      return {
        content: [
          {
            type: "text",
            text: `Successfully created note "${title}" with ID: ${id}`,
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
      const key = id.startsWith("note:") ? id : `note:${id}`;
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

  return server;
}
