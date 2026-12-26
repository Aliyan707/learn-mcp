import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createServer } from "./server";
import type { Env } from "./index";

/** A tiny in-memory stand-in for Workers KV: just the calls the server uses. */
function fakeKV() {
  const store = new Map<string, { value: string; metadata?: unknown }>();
  return {
    store,
    async get(key: string) {
      return store.get(key)?.value ?? null;
    },
    async put(key: string, value: string, options?: { metadata?: unknown }) {
      store.set(key, { value, metadata: options?.metadata });
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list(options?: { prefix?: string }) {
      const keys = [...store.entries()]
        .filter(([name]) => name.startsWith(options?.prefix ?? ""))
        .map(([name, entry]) => ({ name, metadata: entry.metadata }));
      return { keys, list_complete: true, cursor: undefined };
    },
  };
}

describe("MCP Server Factory & Tools", () => {
  let kv: ReturnType<typeof fakeKV>;

  it("should create a stateless server instance", () => {
    const mockEnv = {} as Env;
    const server1 = createServer(mockEnv);
    const server2 = createServer(mockEnv);
    expect(server1).not.toBe(server2);
  });

  it("list_notes returns individual note details in text and structuredContent", async () => {
    kv = fakeKV();
    const env = { NOTES: kv as unknown as Env["NOTES"] } as Env;
    const server = createServer(env);

    // Add some notes via KV directly (simulating what create_note would do)
    await kv.put("note:1024", JSON.stringify({ id: "note:1024", title: "Karachi Foods price list", createdAt: "2026-12-24" }));
    await kv.put("note:1025", JSON.stringify({ id: "note:1025", title: "Customer follow-up", createdAt: "2026-12-24" }));

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client(
      { name: "test-client", version: "1.0.0" },
      { versionNegotiation: { mode: "auto" } }
    );
    await client.connect(clientTransport);

    // Test list_notes returns details in text content
    const listResult = await client.callTool({ name: "list_notes", arguments: {} });

    // Should show individual note details in text
    const contentText = (listResult.content[0] as { type: "text"; text: string }).text;
    expect(contentText).toContain("note:1024");
    expect(contentText).toContain("note:1025");
    expect(contentText).toContain("Karachi Foods price list");
    expect(contentText).toContain("Customer follow-up");

    // Should return structuredContent with individual note details
    const structured = listResult.structuredContent as { notes: { id: string; title: string; createdAt: string }[]; count: number };
    expect(structured.count).toBe(2);
    expect(structured.notes).toHaveLength(2);
    expect(structured.notes[0].id).toBe("note:1024");
    expect(structured.notes[0].title).toBe("Karachi Foods price list");
    expect(structured.notes[0].createdAt).toBe("2026-12-24");
    expect(structured.notes[1].id).toBe("note:1025");
    expect(structured.notes[1].title).toBe("Customer follow-up");
    expect(structured.notes[1].createdAt).toBe("2026-12-24");

    await client.close();
  });

  it("list_notes returns 'No notes found.' when no notes exist", async () => {
    kv = fakeKV();
    const env = { NOTES: kv as unknown as Env["NOTES"] } as Env;
    const server = createServer(env);

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client(
      { name: "test-client", version: "1.0.0" },
      { versionNegotiation: { mode: "auto" } }
    );
    await client.connect(clientTransport);

    const listResult = await client.callTool({ name: "list_notes", arguments: {} });
    const noNotesText = (listResult.content[0] as { type: "text"; text: string }).text;
    expect(noNotesText).toBe("No notes found.");

    await client.close();
  });
});
