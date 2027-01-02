import {
  McpServer,
  ResourceNotFoundError,
  ResourceTemplate,
  type ServerNotifier,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Env } from "./index.js";

// Per-tenant key prefixing: org:<orgId>:user:<userId>:note:<noteId>
// This ensures notes are isolated per organization. The orgId and userId
// come from the verified JWT token attached to each request.
const KEY_PREFIX = "org:";

// Note IDs are UUIDs; this also guards the note://{id} resource against odd input.
const NOTE_ID = /^[A-Za-z0-9-]{1,64}$/;

// Tags are short lowercase labels like "pricing" or "follow-up".
const tagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,31}$/, "Tags are 1-32 characters: lowercase letters, digits and hyphens");

/** Extract orgId and userId from the MCP context. */
function getContext(extra: any): { orgId: string; userId: string } {
  // The context comes from the `auth.check` result in index.ts
  const user = extra?.user;
  if (!user) {
    return { orgId: "personal", userId: "anonymous" };
  }

  // If the user has an active organization, use it.
  // Otherwise, use a personal organization based on their user ID.
  const orgId = user.activeOrganizationId || `personal:${user.id}`;
  const userId = user.id;
  return { orgId, userId };
}

/** Build a tenant-keyed KV key for a note. */
function noteKey(orgId: string, userId: string, noteId: string): string {
  return `${KEY_PREFIX}${orgId}:user:${userId}:note:${noteId}`;
}

/** Normalize a note ID: accepts "abc" or "note:abc" and returns "abc", or null if it isn't a valid ID. */
function normalizeId(id: string): string | null {
  const raw = id.startsWith(KEY_PREFIX) ? id.slice(KEY_PREFIX.length) : id;
  return NOTE_ID.test(raw) ? raw : null;
}

function noteUri(id: string): string {
  return `note://${id}`;
}

interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  // Optional so notes saved before tags existed still load.
  tags?: string[];
}

type NoteSummary = Omit<Note, "content">;

/** Lists every note (newest first), optionally only those with a given tag. */
async function listNotes(env: Env, orgId: string, userId: string, tag?: string): Promise<NoteSummary[]> {
  const notes: NoteSummary[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.NOTES.list<NoteSummary>({ prefix: noteKey(orgId, userId, ""), cursor });
    for (const key of page.keys) {
      if (key.metadata?.title) {
        notes.push(key.metadata);
      } else {
        // Notes written before step 4 have no metadata, so read the full value.
        // key.name is the full key like "org:abc:user:xyz:note:uuid"
        const noteId = key.name.slice(noteKey(orgId, userId, "").length);
        const note = await getNote(env, orgId, userId, noteId);
        if (note) {
          notes.push({ id: note.id, title: note.title, createdAt: note.createdAt, tags: note.tags ?? [] });
        }
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  const filtered = tag ? notes.filter((n) => n.tags?.includes(tag)) : notes;
  return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function getNote(env: Env, orgId: string, userId: string, id: string): Promise<Note | null> {
  const raw = await env.NOTES.get(noteKey(orgId, userId, id));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Note;
  } catch {
    return null; // a malformed value is treated as missing
  }
}

async function saveNote(env: Env, orgId: string, userId: string, note: Note): Promise<void> {
  const summary: NoteSummary = {
    id: note.id,
    title: note.title,
    createdAt: note.createdAt,
    tags: note.tags ?? [],
  };
  await env.NOTES.put(noteKey(orgId, userId, note.id), JSON.stringify(note), { metadata: summary });
}

/** Accepts "abc" or "note:abc" and returns "abc", or null if it isn't a valid ID. */

/** The note as Markdown: what a host attaches when the user picks the resource. */
function noteAsMarkdown(note: Note): string {
  const lines = [`# ${note.title}`, "", `Created: ${note.createdAt}`];
  if (note.tags?.length) lines.push(`Tags: ${note.tags.join(", ")}`);
  lines.push("", note.content);
  return lines.join("\n");
}

/**
 * The part of the handler's `notify` controls this server uses. Optional, so
 * tests (and anything without an open subscriptions/listen stream) can skip it.
 */
export type NotesNotifier = Pick<ServerNotifier, "resourcesChanged">;

export function createServer(env: Env, notify?: NotesNotifier, auth?: any) {
  const server = new McpServer({
    name: "notes-server",
    version: "1.1.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Customer Notes",
      description:
        "Lists saved customer account notes with their ID, title, tags and creation date, newest first. Pass a tag to list only notes with that tag. Use this when the user asks to see, browse or find customer notes, then call get_note for a note's full text.",
      inputSchema: z.object({
        tag: tagSchema.optional().describe('Only list notes with this tag, e.g. "pricing"'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ tag }, extra) => {
      const { orgId, userId } = getContext(extra);
      const notes = await listNotes(env, orgId, userId, tag);
      const scope = tag ? ` tagged "${tag}"` : "";
      const text = notes.length
        ? [`Found ${notes.length} note(s)${scope}:`, ...notes.map((n) => `- ${n.id}: ${n.title}${formatTags(n.tags)}`)].join("\n")
        : `No customer notes found${scope}.`;
      return {
        content: [{ type: "text", text }],
        structuredContent: { notes, count: notes.length },
      };
    }
  );

  server.registerTool(
    "get_note",
    {
      title: "Get a Specific Note",
      description:
        "Retrieves the full text, tags and details of a specific customer note by its unique ID. Use this after listing notes when the user wants full details of one note.",
      inputSchema: z.object({
        id: z.string().min(1).max(64).describe("The unique ID of the note to retrieve, as returned by list_notes"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async ({ id }, extra) => {
      const { orgId, userId } = getContext(extra);
      const noteId = normalizeId(id);
      const note = noteId ? await getNote(env, orgId, userId, noteId) : null;
      if (!note) {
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
      return {
        content: [
          {
            type: "text",
            text: `Note "${note.title}" (ID: ${note.id})${formatTags(note.tags)}:\n${note.content}`,
          },
        ],
        structuredContent: { ...note, tags: note.tags ?? [] },
      };
    }
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Customer Note",
      description:
        'Creates a new customer account note with a title, content and optional tags. Use this whenever the user dictates or asks to record a note about a customer. Add tags for the topics the note covers (e.g. "pricing", "follow-up") so notes can be filtered and summarized by tag later.',
      inputSchema: z.object({
        title: z.string().min(1).max(100).describe("A short, descriptive title for the note"),
        content: z.string().min(1).max(2000).describe("The full body text of the customer note"),
        tags: z
          .array(tagSchema)
          .max(10)
          .optional()
          .describe('Up to 10 lowercase topic tags, e.g. ["pricing", "follow-up"]'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ title, content, tags }, extra) => {
      const { orgId, userId } = getContext(extra);
      const note: Note = {
        id: crypto.randomUUID(),
        title,
        content,
        createdAt: new Date().toISOString(),
        tags: [...new Set(tags ?? [])], // drop duplicate tags
      };
      await saveNote(env, orgId, userId, note);
      // A new note:// resource exists, so tell listening clients to re-list.
      notify?.resourcesChanged();
      return {
        content: [
          {
            type: "text",
            text: `Successfully created note "${title}" with ID: ${note.id}${formatTags(note.tags)}`,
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
      description:
        "Permanently deletes a customer note by its unique ID. Use this only when the user explicitly asks to delete or remove a note.",
      inputSchema: z.object({
        id: z.string().min(1).max(64).describe("The unique ID of the note to delete"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
    },
    async ({ id }, extra) => {
      const { orgId, userId } = getContext(extra);
      const noteId = normalizeId(id);
      const note = noteId ? await getNote(env, orgId, userId, noteId) : null;
      if (!noteId || !note) {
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
      await env.NOTES.delete(noteKey(orgId, userId, noteId));
      // That note:// resource is gone, so tell listening clients to re-list.
      notify?.resourcesChanged();
      return {
        content: [{ type: "text", text: `Successfully deleted note with ID: ${noteId}` }],
        structuredContent: { deletedId: noteId, success: true },
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Resources: application-controlled. The host decides what to attach,
  // usually because the user picked it. One template serves every note.
  // ---------------------------------------------------------------------------

  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      // Lets hosts show every note in their resource picker.
      list: async (extra) => {
        const { orgId, userId } = getContext(extra);
        return {
          resources: (await listNotes(env, orgId, userId)).map((n) => ({
            uri: noteUri(n.id),
            name: n.title,
            title: n.title,
            description: `Customer note from ${n.createdAt.slice(0, 10)}${formatTags(n.tags)}`,
            mimeType: "text/markdown",
            annotations: { lastModified: n.createdAt },
          })),
        };
      },
      // Autocompletes the {id} part as the user types.
      complete: {
        id: async (value) =>
          (await listNotes(env, "personal", "anonymous"))
            .map((n) => n.id)
            .filter((id) => id.startsWith(value))
            .slice(0, 100),
      },
    }),
    {
      title: "Customer Note",
      description: "One customer account note as Markdown: title, date, tags and text.",
      mimeType: "text/markdown",
      // Notes become per-user in step 4, so never let a shared cache reuse them,
      // and don't let clients keep a stale copy after a note changes.
      cacheHint: { cacheScope: "private", ttlMs: 0 },
    },
    async (uri, { id }, extra) => {
      const { orgId, userId } = getContext(extra);
      const raw = Array.isArray(id) ? id[0] : id;
      const noteId = raw ? normalizeId(raw) : null;
      const note = noteId ? await getNote(env, orgId, userId, noteId) : null;
      if (!note) {
        // The spec says a missing resource is an error, never an empty contents list.
        throw new ResourceNotFoundError(uri.href, `No note found at ${uri.href}. List resources to see available notes.`);
      }
      return {
        contents: [{ uri: uri.href, mimeType: "text/markdown", text: noteAsMarkdown(note) }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Prompts: user-controlled. The user picks this from a slash menu.
  // It only builds a message; the model then uses the tools above.
  // ---------------------------------------------------------------------------

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize my notes",
      description: "Summarize your customer notes, optionally only those with one tag.",
      argsSchema: z.object({
        tag: z
          .string()
          .optional()
          .describe('Only summarize notes with this tag, e.g. "pricing". Leave empty for all notes.'),
      }),
    },
    async ({ tag }) => {
      // Prompt arguments arrive as free text, so normalize and check the tag here.
      const parsed = tag?.trim() ? tagSchema.safeParse(tag) : undefined;
      if (parsed && !parsed.success) {
        throw new Error(`"${tag}" is not a valid tag. Tags are 1-32 lowercase letters, digits and hyphens.`);
      }
      const cleanTag = parsed?.data;

      const scope = cleanTag ? `my customer notes tagged "${cleanTag}"` : "all my customer notes";
      const listStep = cleanTag
        ? `1. Call list_notes with tag "${cleanTag}" to find the notes.`
        : "1. Call list_notes to find the notes.";

      const text = [
        `Summarize ${scope}.`,
        "",
        listStep,
        `2. Read each note's full text with get_note (or its ${noteUri("<id>")} resource, if it is already attached).`,
        "3. Write a short summary grouped by customer: key facts, open questions and action items with any dates.",
        "4. Cite the note ID for each point, and don't add anything the notes don't say.",
        "",
        "If there are no matching notes, say so instead of guessing.",
      ].join("\n");

      return {
        description: `Summary of ${scope}`,
        messages: [{ role: "user", content: { type: "text", text } }],
      };
    }
  );

  return server;
}

/** Format tags as " [tag1, tag2]" or "" if empty. */
function formatTags(tags: string[] | undefined): string {
  return tags && tags.length ? ` [${tags.join(", ")}]` : ""
}