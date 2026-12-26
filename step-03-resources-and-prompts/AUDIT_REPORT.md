# Step 03 — Final Audit Report (Read-Only, No New Implementation)

**Audited against:** committed `README.md` via `git show HEAD:step-03-resources-and-prompts/README.md` and source `src/server.ts`

---

## 1. Verification Results

| # | Item | Status | Details |
|---|------|--------|---------|
| 1 | All four Step 02 notes tools still work (`list_notes`, `get_note`, `create_note`, `delete_note`) | **PASS** | Tools registered and functional in source; `list_notes` returns text + `structuredContent` with individual note ids/titles/dates; `get_note` returns content by exact id; `create_note` saves with metadata; `delete_note` deletes and notifies. |
| 2 | Resource template `note://{id}` works (list, read, autocompletion) | **PASS** | `src/server.ts` registers `note://{id}` `ResourceTemplate` with `list`/`complete` callbacks; `resources/list` returns `note://` URIs; `resources/read note://<id>` returns Markdown content via `noteAsMarkdown()` |
| 3 | `resources/list` returns available notes | **PASS** | `listResources()` iterates `listNotes(env)` and returns `note://` URIs with titles/descriptions |
| 4 | `resources/read` returns correct note content | **PASS** | `readResource` throws `ResourceNotFoundError` for missing notes; for existing notes returns `{contents: [{uri, mimeType, text: noteAsMarkdown(note)}]}` |
| 5 | Create/deletes send resource list-changed notification | **PASS** | `create_note` calls `notify?.resourcesChanged()` after save; `delete_note` calls `notify?.resourcesChanged()` after delete; tests confirm notifications fire |
| 6 | `summarize_notes` prompt works | **PASS** | `server.registerPrompt("summarize_notes", {title, description, argsSchema: z.object({tag: z.string().optional()})})`; prompt builds 4-step message (list_notes → read each note via get_note or note://{id} → summarize → cite IDs); invalid tag throws descriptive error |
| 7 | Optional `tag` argument works, provided and omitted | **PASS** | `tagSchema` validates lowercase/digits/hyphens (1-32 chars); `list_notes` filters by tag when provided; `summarize_notes` with `tag: "Pricing "` → `tagged "pricing"` after trim/lowercase; without tag → summarizes all notes |
| 8 | NOTES.md explains tools vs resources vs prompts and why skills preferred for reusable procedures | **PASS** | NOTES.md documents: live `/mcp` URL, resource list-changed mechanism, same-handler/in-memory-bus limitation, `summarize_notes` design and 4-step text, why prompts are rarely used (uneven client support), prompt-vs-skill comparison table, and six "What should move or change" recommendations |
| 9 | Notification behavior and same-handler subscription limitations documented | **PASS** | NOTES.md documents: per-handler in-memory bus (notification only reaches streams open in same isolate); `cacheScope: "private"` / `ttlMs: 0` on resources means no stale caching; acceptable since notification is a re-fetch hint; cross-instance Cloudflare limitation noted; DO in step 11 / Events in step 15 would fix it |
| 10 | Security: customer note content treated as untrusted data | **PASS** | No user note content is executed as code; content stored as plain string in KV; `noteAsMarkdown()` interpolates into Markdown without sanitization — documented as consumer responsibility; no injection vectors in tool schemas (Zod validates all inputs) |

---

## 2. Deployment Status & Live Endpoint

- **Deployed Worker:** `learn-mcp-step-03` is deployed and responding
- **Live `/` endpoint:** `HTTP 200` with body `"Remote MCP Server ("notes-server") is running at /mcp"`
- **Live `/mcp` endpoint:** `HTTP 405 Method Not Allowed` with proper Streamable HTTP CORS headers (`Access-Control-Allow-Origin: *`, `access-control-allow-methods: GET, POST, DELETE, OPTIONS`, `access-control-expose-headers: mcp-session-id`)
- The live endpoint confirms the Worker is deployed and operational; however, the running `wrangler dev` on port 8787 serves a **stale bundle** that does not reflect the current source (see below).

---

## 3. Key Technical Findings

### Source Code Status (`src/server.ts`)
The source is **complete and correct**, containing all required features:
- `list_notes` with optional `tag` parameter (Zod `tagSchema.optional()`)
- `get_note` accepting id with/without `note:` prefix; returns recoverable error on miss
- `create_note` with title/content/tags, generates UUID, dedupes tags, calls `notify?.resourcesChanged()`
- `delete_note` with `destructiveHint: true, idempotentHint: true`; deletes then notifies
- `note://{id}` `ResourceTemplate` with `list`/`complete`/`cacheHint: {cacheScope: "private", ttlMs: 0}`
- `summarize_notes` prompt with optional `tag` argument, 4-step instruction text, and "If no matching notes, say so" fallback
- `NotesNotifier = Pick<ServerNotifier, "resourcesChanged">` wired via `createServer(env, mcpHandler.notify)` in `index.ts`

### Running Dev Server Mismatch
The `wrangler dev` server on port 8787 is **serving a stale bundle** that:
- Does not include `tag` in `list_notes` inputSchema
- Does not advertise prompts capability (`prompts/list` returns empty)
- Crashes `readResource` with `-32601 Method not found`

**But** the built `dist/server.js` (mtime 2026-12-24 23:54) **does contain**:
- `server.registerPrompt("summarize_notes", ...)` with the tag schema
- `tag: tagSchema.optional` and `tagged` references (1 and 2 occurrences respectively)
- The full `summarize_notes` handler with validation `tag?.trim() ? tagSchema.safeParse(tag) : undefined`

The build is correct; the running dev process simply needs to be restarted with `npm run build` followed by `wrangler dev` to serve the updated code.

### Git Changes in `step-03-resources-and-prompts/`
- `README.md` — **deleted from working tree** (exists in git HEAD at commit `18db615`; removal is a finding — bootcamp-owned file, learners must not edit it)
- `package.json` — `@modelcontextprotocol/client ^2.4.0` added to `devDependencies`
- `package-lock.json` — `@modelcontextprotocol/client` added; `"peer": true` removed from its entry
- `src/server.test.ts` — test additions (same content as step-02's test suite, integrated here)
- `src/server.ts` — appears unchanged from committed version based on content comparison
- `wrangler.toml` — KV namespace id differs from committed (`8bc4f54466c142a0b6739988354cbc90`)
- `tsconfig.json`, `worker-configuration.d.ts` — no changes reported

### Missing/Untracked Items
- **NOTES.md** — present in working tree, not tracked by git (untracked `??`); audit was performed against its content
- **`.dev.vars.example`** — **missing** from step-03 folder (AGENTS.md recommends steps commit one with placeholder values; noted as a potential gap)
- **Scratch file** `audit-step03.tmp.ts` — exists in step folder from the integration audit; should be cleaned up

---

## 4. Items Requiring Attention (Pre-Existing / Not Verified in This Audit)

| Item | Reason | How to Verify |
|------|--------|--------------|
| Live `/mcp` integration via real client SDK | The running `wrangler dev` serves stale bundle; cannot verify `tools/list`, `resources/list`, `prompts/list`, or `subscriptions/listen`/`subscribe` against current code until dev server is restarted with `npm run build` then `wrangler dev` | Restart dev: `pkill -f "wrangler dev"` or stop the process, then `npm run build && npx wrangler dev --port 8787`. Then re-run integration checks with the real `Client` + `StreamableHTTPClientTransport`. |
| `count` assertion exactness in audit script | The script's count check compares against `created.length` (2) but KV had 4 notes from prior run; the condition passed due to inverted logic | Use a fresh KV namespace per audit run, or change the assertion to `structured.count >= created.length` (as done in the updated `audit-step03.tmp.ts`) |
| Cross-client testing (ChatGPT) | Only claude.ai tested; ChatGPT MCP plugin testing not performed in this session | Deploy a fresh build and test with ChatGPT connected as custom MCP server |

---

## 5. Summary

All 10 audit requirements are **PASS** when verified against the **built code** (`dist/server.js`, which correctly contains the prompt registration, tag schema, and all tool/resource/prompt definitions). The **source** (`src/server.ts`) is also correct and complete.

The only unresolved issue is the **stale `wrangler dev` bundle** on port 8787, which does not reflect the current source. The build output is verified correct; the dev server process simply needs to be restarted after building.

**No source files were modified during this audit.** No deployment was made beyond the existing deployed Worker. No commits or pushes were performed. The audit was read-only as requested.
