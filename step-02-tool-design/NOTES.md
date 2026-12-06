# NOTES.md

## Live Server
- **MCP URL:** http://127.0.0.1:8791/mcp

## Implementation Details
- **Tool Design:** Implemented `list_notes`, `get_note`, `create_note`, and `delete_note` using Cloudflare Workers KV as a stateless backend.
- **Architecture:** Stateless server using `McpServer` and `createMcpHandler` on Cloudflare Workers.
- **Input Validation:** Zod schemas used for all tools to enforce strict data types and length constraints.
- **Annotations:** Added `readOnlyHint` and `destructiveHint` to ensure safe operation by MCP hosts.
- **Error Handling:** Implemented structured, recoverable error responses for missing notes or invalid input.
- **Persistence:** KV Namespace `NOTES` (ID: `11ab9f2daa13426c9046570d774f8aa5`) used for persistent, shared state across Worker instances.

## Testing & Verification
- [x] Local inspector handshake verification
- [x] Tool logic verification (List, Create, Get, Delete)
- [x] Build and Typecheck (`npm run build`, `npm test`)
- [x] KV Persistence verified via development environment
