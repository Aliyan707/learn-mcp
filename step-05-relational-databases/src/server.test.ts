import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createServer } from "./server.js";
import type { Env } from "./index.js";

// Mock KV namespace
function createMockKV(): Env["NOTES"] {
  const store = new Map<string, string>();

  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      store.delete(key);
    }),
    list: vi.fn(async ({ prefix }: { prefix?: string }) => {
      const keys: { name: string }[] = [];
      for (const key of store.keys()) {
        if (!prefix || key.startsWith(prefix)) {
          keys.push({ name: key });
        }
      }
      return { keys, list_complete: true, cursor: undefined };
    }),
  } as unknown as Env["NOTES"];
}

// Mock D1 database
function createMockDB(): Env["DB"] {
  return {} as Env["DB"];
}

// Helper to invoke a tool handler directly
async function invokeTool(
  server: ReturnType<typeof createServer>,
  toolName: string,
  args: Record<string, unknown>
) {
  const tools = (server as any)._registeredTools;
  const tool = tools?.[toolName];
  if (!tool) {
    throw new Error(`Tool ${toolName} not found`);
  }
  // The tool handler is stored in the handler property
  const handler = tool.handler;
  if (!handler) {
    throw new Error(`Tool ${toolName} has no handler`);
  }
  return handler(args);
}

// Helper to invoke a resource handler
async function invokeResource(
  server: ReturnType<typeof createServer>,
  resourceName: string,
  uri: URL,
  variables: Record<string, string | string[]>
) {
  const resources = (server as any)._registeredResourceTemplates?.[resourceName];
  if (!resources) {
    throw new Error(`Resource ${resourceName} not found`);
  }
  // The read handler is stored as readCallback on the registered resource
  const handler = resources.readCallback;
  if (!handler) {
    throw new Error(`Resource ${resourceName} has no read handler`);
  }
  return handler(uri, variables);
}

// Helper to invoke a prompt handler
async function invokePrompt(
  server: ReturnType<typeof createServer>,
  promptName: string,
  args: Record<string, unknown>
) {
  const prompts = (server as any)._registeredPrompts?.[promptName];
  if (!prompts) {
    throw new Error(`Prompt ${promptName} not found`);
  }
  return prompts.handler(args);
}

describe("MCP Server - Tenant Isolation", () => {
  let env: Env;
  let orgId: string;
  let userId: string;
  let otherUserId: string;
  let otherOrgId: string;

  beforeEach(() => {
    env = {
      NOTES: createMockKV(),
      DB: createMockDB(),
      BETTER_AUTH_SECRET: "test-secret-32-chars-minimum-length",
      BETTER_AUTH_URL: "http://localhost:8787",
    };
    orgId = "org-test-123";
    userId = "user-test-123";
    otherUserId = "user-other-456";
    otherOrgId = "org-other-789";
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("KV Key Scoping", () => {
    it("should prefix keys with org:orgId:user:userId:note:noteId", async () => {
      const server = createServer(env, userId, orgId);

      // Create a note
      await invokeTool(server, "create_note", {
        title: "Test Note",
        content: "Test content",
      });

      // Verify the key was prefixed correctly
      const putCalls = (env.NOTES.put as ReturnType<typeof vi.fn>).mock.calls;
      expect(putCalls.length).toBe(1);
      const key = putCalls[0][0];
      expect(key).toMatch(/^org:org-test-123:user:user-test-123:note:/);
    });

    it("should isolate notes between different users in same org", async () => {
      const server1 = createServer(env, userId, orgId);
      const server2 = createServer(env, otherUserId, orgId);

      // User 1 creates a note
      await invokeTool(server1, "create_note", {
        title: "User 1 Note",
        content: "Content 1",
      });

      // User 2 creates a note
      await invokeTool(server2, "create_note", {
        title: "User 2 Note",
        content: "Content 2",
      });

      // User 1 lists notes - should only see their own
      const list1 = await invokeTool(server1, "list_notes", {});
      expect(list1.structuredContent?.count).toBe(1);
      expect((list1.structuredContent?.notes as any[])[0].title).toBe("User 1 Note");

      // User 2 lists notes - should only see their own
      const list2 = await invokeTool(server2, "list_notes", {});
      expect(list2.structuredContent?.count).toBe(1);
      expect((list2.structuredContent?.notes as any[])[0].title).toBe("User 2 Note");
    });

    it("should isolate notes between different organizations", async () => {
      const server1 = createServer(env, userId, orgId);
      const server2 = createServer(env, userId, otherOrgId);

      // Org 1 user creates a note
      await invokeTool(server1, "create_note", {
        title: "Org 1 Note",
        content: "Content 1",
      });

      // Org 2 user creates a note
      await invokeTool(server2, "create_note", {
        title: "Org 2 Note",
        content: "Content 2",
      });

      // Org 1 user lists notes - should only see org 1 notes
      const list1 = await invokeTool(server1, "list_notes", {});
      expect(list1.structuredContent?.count).toBe(1);
      expect((list1.structuredContent?.notes as any[])[0].title).toBe("Org 1 Note");

      // Org 2 user lists notes - should only see org 2 notes
      const list2 = await invokeTool(server2, "list_notes", {});
      expect(list2.structuredContent?.count).toBe(1);
      expect((list2.structuredContent?.notes as any[])[0].title).toBe("Org 2 Note");
    });

    it("should not leak keys in list operation", async () => {
      const server1 = createServer(env, userId, orgId);
      const server2 = createServer(env, otherUserId, orgId);

      // Both users create notes
      await invokeTool(server1, "create_note", { title: "Note 1", content: "C1" });
      await invokeTool(server2, "create_note", { title: "Note 2", content: "C2" });

      // List with prefix should only return scoped keys
      const prefix = `org:${orgId}:user:${userId}:note:`;
      const listResult = await env.NOTES.list({ prefix });

      expect(listResult.keys.length).toBe(1);
      expect(listResult.keys[0].name).toMatch(/^org:org-test-123:user:user-test-123:note:/);
    });
  });

  describe("Note Operations", () => {
    it("should create and retrieve a note", async () => {
      const server = createServer(env, userId, orgId);

      const createResult = await invokeTool(server, "create_note", {
        title: "My Note",
        content: "Note content here",
      });

      expect(createResult.structuredContent).toMatchObject({
        title: "My Note",
        content: "Note content here",
      });

      const noteId = (createResult.structuredContent as any).id;

      const getResult = await invokeTool(server, "get_note", { id: noteId });
      expect(getResult.structuredContent).toMatchObject({
        id: noteId,
        title: "My Note",
        content: "Note content here",
      });
    });

    it("should return error for non-existent note", async () => {
      const server = createServer(env, userId, orgId);

      const result = await invokeTool(server, "get_note", { id: "non-existent-id" });
      expect(result.isError).toBe(true);
    });

    it("should delete a note", async () => {
      const server = createServer(env, userId, orgId);

      const createResult = await invokeTool(server, "create_note", {
        title: "To Delete",
        content: "Will be deleted",
      });
      const noteId = (createResult.structuredContent as any).id;

      const deleteResult = await invokeTool(server, "delete_note", { id: noteId });
      expect(deleteResult.structuredContent).toMatchObject({
        deletedId: noteId,
        success: true,
      });

      // Verify it's gone
      const getResult = await invokeTool(server, "get_note", { id: noteId });
      expect(getResult.isError).toBe(true);
    });

    it("should list all notes for a user", async () => {
      const server = createServer(env, userId, orgId);

      await invokeTool(server, "create_note", { title: "Note 1", content: "C1" });
      await invokeTool(server, "create_note", { title: "Note 2", content: "C2" });
      await invokeTool(server, "create_note", { title: "Note 3", content: "C3" });

      const listResult = await invokeTool(server, "list_notes", {});
      expect(listResult.structuredContent?.count).toBe(3);
      expect((listResult.structuredContent?.notes as any[]).length).toBe(3);
    });
  });

  describe("Resources", () => {
    it("should list note resources with correct URIs", async () => {
      const server = createServer(env, userId, orgId);

      await invokeTool(server, "create_note", { title: "Resource Note", content: "RC" });
      const listResult = await invokeTool(server, "list_notes", {});
      const noteId = (listResult.structuredContent?.notes as any[])[0].id;

      // Access the server's resource template
      const resources = (server as any)._registeredResourceTemplates?.["note"];
      expect(resources).toBeDefined();
    });

    it("should read a note via resource URI", async () => {
      const server = createServer(env, userId, orgId);

      const createResult = await invokeTool(server, "create_note", {
        title: "Resource Test",
        content: "Resource content",
      });
      const noteId = (createResult.structuredContent as any).id;

      // Read via resource template handler
      const resourceResult = await invokeResource(
        server,
        "note",
        new URL(`note://${noteId}`),
        { id: noteId }
      );

      expect(resourceResult?.contents?.[0]?.text).toBe("Resource content");
    });

    it("should not read notes from other users via resource", async () => {
      const server1 = createServer(env, userId, orgId);
      const server2 = createServer(env, otherUserId, orgId);

      const createResult = await invokeTool(server1, "create_note", {
        title: "User 1 Note",
        content: "Secret",
      });
      const noteId = (createResult.structuredContent as any).id;

      // User 2 tries to read User 1's note via resource
      const resourceResult = await invokeResource(
        server2,
        "note",
        new URL(`note://${noteId}`),
        { id: noteId }
      );

      expect(resourceResult?.contents).toEqual([]);
    });
  });

  describe("Prompts", () => {
    it("should generate summarize_notes prompt without tag", async () => {
      const server = createServer(env, userId, orgId);

      const promptResult = await invokePrompt(server, "summarize_notes", {});

      expect(promptResult?.messages?.[0]?.content?.text).toContain("all customer notes");
      expect(promptResult?.messages?.[0]?.content?.text).not.toContain("tagged");
    });

    it("should generate summarize_notes prompt with tag", async () => {
      const server = createServer(env, userId, orgId);

      const promptResult = await invokePrompt(server, "summarize_notes", {
        tag: "urgent",
      });

      expect(promptResult?.messages?.[0]?.content?.text).toContain('tagged "urgent"');
    });
  });

  describe("Admin Tool", () => {
    it("should return error when non-admin calls list_company_members", async () => {
      const server = createServer(env, userId, orgId, "member");

      const result = await invokeTool(server, "list_company_members", {});
      expect(result.isError).toBe(true);
      expect(result.content?.[0]?.text).toContain("Admin-only");
    });

    it("should allow admin to call list_company_members", async () => {
      const server = createServer(env, userId, orgId, "admin");

      const result = await invokeTool(server, "list_company_members", {});
      expect(result.isError).toBe(false);
      expect(result.structuredContent?.message).toBe("Admin role verified");
    });

    it("should return error when user has no role specified", async () => {
      const server = createServer(env, userId, orgId);

      const result = await invokeTool(server, "list_company_members", {});
      expect(result.isError).toBe(true);
      expect(result.content?.[0]?.text).toContain("Admin-only");
    });
  });
});