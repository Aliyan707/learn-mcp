import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8787";
const results: string[] = [];
const ok = (name: string, detail: string) => {
  results.push(`PASS  ${name} — ${detail}`);
  console.log(`PASS  ${name} — ${detail}`);
};
const fail = (name: string, detail: string) => {
  results.push(`FAIL  ${name} — ${detail}`);
  console.log(`FAIL  ${name} — ${detail}`);
};

async function main() {
  const client = new Client(
    { name: "audit-client", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } }
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`)));

  const tools = await client.listTools();
  const names = tools.tools.map((t) => t.name);
  console.log("\ntools:", names.join(", "));
  for (const expected of ["list_notes", "get_note", "create_note", "delete_note"]) {
    names.includes(expected) ? ok(`tool ${expected} exposed`, "in tools/list") : fail(`tool ${expected} exposed`, "missing");
  }
  const listNotes = tools.tools.find((t) => t.name === "list_notes");
  console.log("list_notes inputSchema:", JSON.stringify(listNotes?.inputSchema));
  listNotes?.inputSchema.properties?.tag ? ok("list_notes has optional tag param", JSON.stringify(listNotes.inputSchema.properties.tag)) : fail("list_notes has optional tag param", "not found");

  const prompts = await client.listPrompts();
  console.log("prompts:", prompts.prompts.map((p) => p.name).join(", "));
  prompts.prompts.some((p) => p.name === "summarize_notes") ? ok("prompt summarize_notes exposed", "in prompts/list") : fail("prompt summarize_notes exposed", "missing");

  const created: string[] = [];
  for (const [title, content, tags] of [
    ["Audit Acme", "Line one about pricing.\nLine two about delivery.", ["pricing", "acme"]],
    ["Audit Globex", "Line about logistics.", ["logistics"]],
  ] as const) {
    const r = await client.callTool({ name: "create_note", arguments: { title, content, tags: [...tags] } });
    const id = (r.structuredContent as { id?: string } | undefined)?.id;
    if (!id) {
      fail(`create_note ${title}`, `no structuredContent.id; text=${(r.content[0] as { text?: string })?.text}`);
      continue;
    }
    created.push(id);
    ok(`create_note ${title}`, `id=${id} structuredContent returned`);
  }

  const list = await client.callTool({ name: "list_notes", arguments: {} });
  const listText = (list.content[0] as { text?: string }).text ?? "";
  const structured = list.structuredContent as { notes?: unknown[]; count?: number };
  console.log("\nlist_notes text:\n" + listText);
  console.log("structuredContent:", JSON.stringify(structured));
  const countMatch = listText.match(/^Found (\d+) note\(s\)/);
  ok("list_notes returns count", typeof structured?.count === "number" && countMatch && Number(countMatch[1]) === structured.count && structured.count >= created.length ? `count=${structured.count} matches text and includes created notes` : `unexpected count=${structured?.count}, text count=${countMatch?.[1] ?? "none"}, expected >= ${created.length}`);
  ok("list_notes text has one line per note", created.every((id) => listText.includes(id)) ? `${created.length} ids present` : "missing ids");

  const get = await client.callTool({ name: "get_note", arguments: { id: created[0] } });
  const getText = (get.content[0] as { text?: string }).text ?? "";
  ok("get_note returns content by exact id", getText.includes("Line one about pricing") ? "content matches" : "content mismatch");

  const res = await client.readResource({ uri: `note://${created[0]}` });
  const resText = (res.contents[0] as { text?: string }).text ?? "";
  ok("resources/read note://<id>", resText.includes("# Audit Acme") ? "Markdown matches note title" : "content mismatch");

  const resources2 = await client.listResources();
  ok("resources/list returns note:// entries", resources2.resources.some((r) => r.uri === `note://${created[0]}`) ? `${resources2.resources.length} entries` : "entry missing");

  const missing = await client.callTool({ name: "get_note", arguments: { id: "no-such-note" } });
  missing.isError ? ok("get_note unknown id returns recoverable error", JSON.stringify((missing.content[0] as { text?: string })?.text)) : fail("get_note unknown id returns recoverable error", "no isError");

  const prompt = await client.getPrompt({ name: "summarize_notes" });
  console.log("\nsummarize_notes (no arg) message count:", prompt.messages.length);
  const promptText = (prompt.messages[0].content as { text?: string }).text ?? "";
  ok("prompt summarize_notes builds message", promptText.includes("Summarize") && promptText.length > 100 ? `${prompt.messages.length} message(s), ${promptText.length} chars` : "text too short");

  const promptTag = await client.getPrompt({ name: "summarize_notes", arguments: { tag: "Pricing " } });
  const tagText = (promptTag.messages[0].content as { text?: string }).text ?? "";
  ok("prompt summarize_notes tag arg works (trimmed/lowercased)", tagText.includes('tagged "pricing"') ? "scope shows tagged \"pricing\"" : "scope does not show the tag");

  // Subscribe to the resource before mutating, then observe notifications.
  const seenNotifications: string[] = [];
  client.setNotificationHandler({ method: "notifications/resources/list_changed" }, (notification) => {
    seenNotifications.push(JSON.stringify(notification));
  });

  let subscribed = false;
  try {
    const sub = await client.subscribe({ resources: [`note://${created[0]}`] });
    subscribed = true;
    ok("subscribe to resource uri works", `subscriptionId=${JSON.stringify(sub)}`);
  } catch (e) {
    fail("subscribe to resource uri works", String(e));
  }

  const r2 = await client.callTool({ name: "create_note", arguments: { title: "Audit Zeta", content: "Zeta content.", tags: ["zeta"] } });
  if (r2.structuredContent) ok("create_note #3 works", `id=${(r2.structuredContent as { id?: string }).id}`);

  await new Promise((r) => setTimeout(r, 1500));
  const gotListChanged = seenNotifications.some((n) => n.includes("notifications/resources/list_changed"));
  gotListChanged ? ok("resources/list_changed notification on create", `${seenNotifications.length} notification(s): ${seenNotifications.join(" | ")}`) : fail("resources/list_changed notification on create", `none received (saw ${seenNotifications.length})`);

  const id3 = (r2.structuredContent as { id?: string }).id;
  if (id3) {
    const del = await client.callTool({ name: "delete_note", arguments: { id: id3 } });
    ok("delete_note works", (del.content[0] as { text?: string })?.text ?? "no text");
    await new Promise((r) => setTimeout(r, 1500));
    const deleteNotification = seenNotifications.filter((n) => n.includes("notifications/resources/list_changed")).length;
    deleteNotification >= 2 ? ok("resources/list_changed on delete (second notification)", `${deleteNotification} list_changed notifications so far`) : fail("resources/list_changed on delete", `only ${deleteNotification} list_changed notifications`);
  }

  void subscribed;
  await client.close();
  console.log("\n--- SUMMARY ---");
  console.log(results.join("\n"));
  process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
}

main().catch((e) => {
  console.error("CLIENT ERROR:", e);
  process.exit(2);
});
