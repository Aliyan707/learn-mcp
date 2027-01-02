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

describe("notes server", () => {
  let kv: ReturnType<typeof fakeKV>;
  let client: Client;
  let resourcesChanged: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(async () => {
    kv = fakeKV();
    // The fake only implements what the server calls, so cast it to the real type.
    const env = { NOTES: kv as unknown as KVNamespace } as Env;
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    // Stand-in for the handler's notify controls, so we can see when it fires.
    resourcesChanged = vi.fn<() => void>();
    await createServer(env, { resourcesChanged }).connect(serverTransport);
    client = new Client(
      { name: "test-client", version: "1.0.0" },
      { versionNegotiation: { mode: "auto" } }
    );
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
  });

  async function createNote(title: string, content: string, tags?: string[]) {
    const result = await client.callTool({ name: "create_note", arguments: { title, content, tags } });
    return (result.structuredContent as { id: string }).id;
  }

  it("creates a server per call (stateless)", () => {
    const env = { NOTES: kv as unknown as KVNamespace } as Env;
    expect(createServer(env)).not.toBe(createServer(env));
  });

  it("saves tags and filters list_notes by tag", async () => {
    await createNote("Acme pricing", "Wants 10% off", ["Pricing", "acme", "pricing"]);
    await createNote("Beta follow-up", "Call on Friday", ["follow-up"]);

    const all = await client.callTool({ name: "list_notes", arguments: {} });
    expect((all.structuredContent as { count: number }).count).toBe(2);

    const pricing = await client.callTool({ name: "list_notes", arguments: { tag: "pricing" } });
    const { notes } = pricing.structuredContent as { notes: { title: string; tags: string[] }[] };
    expect(notes.map((n) => n.title)).toEqual(["Acme pricing"]);
    // Tags are lowercased and de-duplicated.
    expect(notes[0].tags).toEqual(["pricing", "acme"]);
  });

  it("rejects badly formed tags", async () => {
    const result = await client.callTool({
      name: "create_note",
      arguments: { title: "x", content: "y", tags: ["not a tag!"] },
    });
    expect(result.isError).toBe(true);
    expect(kv.store.size).toBe(0);
  });

  it("still lists notes saved before tags and metadata existed", async () => {
    // Notes written before step 4 were stored without the tenant prefix, but
    // step 4 keys every note as org:<orgId>:user:<userId>:note:<id>. Store the
    // old note under its tenant-prefixed key with no metadata so the fallback
    // path (read the full value) is exercised.
    kv.store.set("org:personal:user:anonymous:note:old-1", {
      value: JSON.stringify({ id: "old-1", title: "Old note", content: "From step 2", createdAt: "2026-12-01T00:00:00.000Z" }),
      metadata: undefined,
    });
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri)).toEqual(["note://old-1"]);
  });

  it("lists every note as a note:// resource", async () => {
    const id = await createNote("Acme pricing", "Wants 10% off", ["pricing"]);

    const { resources } = await client.listResources();
    expect(resources).toHaveLength(1);
    expect(resources[0]).toMatchObject({ uri: `note://${id}`, name: "Acme pricing", mimeType: "text/markdown" });

    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map((t) => t.uriTemplate)).toEqual(["note://{id}"]);
  });

  it("reads a note resource as Markdown", async () => {
    const id = await createNote("Acme pricing", "Wants 10% off", ["pricing"]);

    const { contents } = await client.readResource({ uri: `note://${id}` });
    expect(contents).toHaveLength(1);
    const text = (contents[0] as { text: string }).text;
    expect(text).toContain("# Acme pricing");
    expect(text).toContain("Tags: pricing");
    expect(text).toContain("Wants 10% off");
  });

  it("returns an error, not empty contents, for a missing note", async () => {
    await expect(client.readResource({ uri: "note://does-not-exist" })).rejects.toThrow();
  });

  it("autocompletes note IDs in the resource template", async () => {
    const id = await createNote("Acme pricing", "Wants 10% off");
    const result = await client.complete({
      ref: { type: "ref/resource", uri: "note://{id}" },
      argument: { name: "id", value: id.slice(0, 4) },
    });
    expect(result.completion.values).toContain(id);
  });

  it("offers summarize_notes with an optional tag argument", async () => {
    const { prompts } = await client.listPrompts();
    const prompt = prompts.find((p) => p.name === "summarize_notes");
    expect(prompt?.arguments).toEqual([expect.objectContaining({ name: "tag", required: false })]);
  });

  it("builds a summarize_notes message for all notes", async () => {
    const { messages } = await client.getPrompt({ name: "summarize_notes", arguments: {} });
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe("user");
    const text = (messages[0].content as { text: string }).text;
    expect(text).toContain("all my customer notes");
    expect(text).toContain("Call list_notes to find");
  });

  it("builds a summarize_notes message for one tag, without touching KV", async () => {
    const { messages } = await client.getPrompt({ name: "summarize_notes", arguments: { tag: " Pricing " } });
    const text = (messages[0].content as { text: string }).text;
    expect(text).toContain('tagged "pricing"');
    expect(text).toContain('list_notes with tag "pricing"');
    expect(kv.store.size).toBe(0);
  });

  it("refuses an invalid tag in summarize_notes", async () => {
    await expect(client.getPrompt({ name: "summarize_notes", arguments: { tag: "bad tag!" } })).rejects.toThrow();
  });

  it("sends resources list-changed when a note is created or deleted", async () => {
    const id = await createNote("Acme pricing", "Wants 10% off");
    expect(resourcesChanged).toHaveBeenCalledTimes(1);

    await client.callTool({ name: "delete_note", arguments: { id } });
    expect(resourcesChanged).toHaveBeenCalledTimes(2);
  });

  it("doesn't notify when nothing changed", async () => {
    await client.callTool({ name: "list_notes", arguments: {} });
    await client.callTool({ name: "delete_note", arguments: { id: "does-not-exist" } });
    await client.callTool({ name: "create_note", arguments: { title: "x", content: "y", tags: ["bad tag!"] } });
    expect(resourcesChanged).not.toHaveBeenCalled();
  });
});
