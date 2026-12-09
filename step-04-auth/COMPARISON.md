# Tool Design Comparison: Bad vs. Good MCP Tools

Stockroom sales reps rely on AI assistants to record and retrieve customer account notes accurately. A poorly designed tool causes LLM confusion, incorrect parameter passing, security risks, and failed calls. Below is a comparison between a deliberately badly designed tool and our production-ready notes toolset.

## 1. Deliberately Badly Designed Tool (`handle_data`)

```typescript
server.registerTool(
  "handle_data",
  {
    title: "Handle Data",
    description: "Does things with notes or records.",
    inputSchema: z.object({
      payload: z.any().describe("Some data"),
    }),
  },
  async ({ payload }) => { ... }
);
```

### Why it fails frequently:
- **Vague Name (`handle_data`)**: The model has no semantic clue whether this tool reads notes, saves sales orders, deletes customer accounts, or queries inventory.
- **Uninformative Description**: `"Does things with notes or records."` provides zero guidance on *when* or *under what circumstances* the LLM should invoke it.
- **Loose / Unbounded Schema (`z.any()`)**: Accepts arbitrary untyped payloads. The model often hallucinates invalid object structures or passes raw text strings instead of structured records, leading to runtime crashes or silent corruptions.
- **Missing Annotations**: Because `readOnlyHint` and `destructiveHint` are absent, host applications cannot determine whether the tool modifies data, forcing unnecessary confirmation prompts or risking unauthorized writes.

---

## 2. Well-Designed Tool Set (`create_note`, `get_note`, `list_notes`, `delete_note`)

```typescript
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
  async ({ title, content }) => { ... }
);
```

### Why it succeeds consistently:
- **Precise, Intent-Driven Naming**: `create_note`, `get_note`, `list_notes`, and `delete_note` clearly communicate their exact domain capabilities to the model.
- **Actionable Descriptions**: Descriptions explicitly state *when* to invoke each tool (e.g., *"Use this whenever the user dictates or asks to record a note about a customer"*).
- **Strict Guardrail Schemas**: Utilizing `z.string().min(1).max(...)` prevents empty titles, malformed objects, or oversized payloads, catching errors at validation time before hitting KV storage.
- **Structured Output & Annotations**: Returns both human-readable text and clean `structuredContent` objects while explicitly marking destructive actions (`delete_note`) and read-only queries (`list_notes`, `get_note`) for host permission systems.
