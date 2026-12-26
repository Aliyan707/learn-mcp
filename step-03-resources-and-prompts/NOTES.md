# Step 03: Resources and Prompts

Live `/mcp` URL: https://learn-mcp-step-03.learn-mcp-app.workers.dev/mcp

## Resource list-changed notifications

Each note is a resource at `note://{id}`. `resources/list` lists every note and `resources/read` returns a note's text as Markdown. When `create_note` or `delete_note` changes the set of notes, the server calls `handler.notify.resourcesChanged()`. That sends `notifications/resources/list_changed` to every client holding an open `subscriptions/listen` stream that asked for `resourcesListChanged`.

### Why only open streams on the same handler get it

- `notify` publishes to an in-memory event bus that belongs to one handler object. Each `subscriptions/listen` stream registers on that bus while it is open, and the notification goes to the streams registered at that moment. Nothing is stored or replayed, so a client that isn't listening then never sees it.
- The handler is created once per Worker instance (in `src/index.ts`), not once per request. If each request had its own handler, the `create_note` request would publish to an empty bus and the open stream, sitting on a different bus, would hear nothing.
- In production Cloudflare runs many Worker instances that share no memory. A `create_note` handled by one instance can't reach a listen stream held by another.

### Why that is fine for this step

- The notification is only a hint to re-fetch the list. It carries no data.
- Every `resources/list` reads KV fresh and returns `ttlMs: 0` with `cacheScope: "private"`, so a client that misses the hint still gets the right notes next time it lists.
- `wrangler dev` runs a single instance, so the notification always arrives locally.
- Reaching every instance needs a shared event bus, such as a Durable Object that fans events out. That belongs to later steps (Durable Objects in step 11, Events in step 15).

### Tested

With `npm run dev`, one `curl.exe` held a `subscriptions/listen` stream open and a second called `create_note`. The stream printed `notifications/subscriptions/acknowledged`, then `notifications/resources/list_changed` with `subscriptionId: 1`. Deleting a note sent a second `list_changed`.

## The summarize_notes prompt

`summarize_notes` takes one optional argument, `tag`. It checks the tag (1-32 lowercase letters, digits and hyphens) and returns a single user message. That message tells the model to:

1. Call `list_notes`, passing the tag if one was given, to find the notes.
2. Read each note's full text with `get_note`, or from its `note://<id>` resource if the host already attached it.
3. Summarize by customer: key facts, open questions, and action items with dates.
4. Cite a note ID for every point and add nothing the notes don't say. If no notes match, say so instead of guessing.

The prompt itself reads no data and changes nothing. It only builds the message, and the model does the work with the tools and resources.

## Why MCP prompts are rarely used today

- **The user has to find and pick them.** A prompt is user-controlled: it only runs when someone opens a slash menu or picker and chooses it. Most people just type what they want, so the model never sees the prompt.
- **Clients show them unevenly.** Some clients show prompts in a menu, some hide them, and some don't support them at all, so a server can't count on users seeing them.
- **They are a one-off paste.** Picking a prompt drops its whole text into the conversation at that moment. It doesn't stay available for the model to reuse later in the chat, or in a chat where the user didn't pick it.
- **They overlap with things that work better.** Clear tool descriptions already tell the model when to call a tool, and reusable procedures now ship as skills. MCP's maintainers say prompts have mostly fallen out of use, so this bootcamp keeps them to this step.

## How a skill served over MCP (step 10) differs

| | MCP prompt (`summarize_notes`) | Skill over MCP (step 10) |
|---|---|---|
| **Who picks it** | The user, from a slash menu or picker. | The model. It sees each skill's short name and description and decides when a task needs it. The client asks the user to approve a server's skill before it loads. |
| **When it loads** | Immediately and in full, as soon as the user picks it, whether it is needed or not. | On demand (progressive disclosure). Only the short metadata is in context up front, and the full instructions load when the task calls for them. |
| **Why it works better across clients** | It depends on every client building a prompt menu and on every user finding it. | It works from what the user asks for, with no menu to find. The playbook lives on the server next to the tools, so every connected client gets the same version, and the server can serve each company its own skill. Users install nothing. |

In short: a prompt is a template a person has to remember to use, while a skill is know-how the model reaches for when it needs it. Skills over MCP is still a Beta extension, so check the [client support matrix](https://modelcontextprotocol.io/extensions/client-matrix) for which clients support it.

## Review: tool, resource or prompt?

The rule I used: **if it changes data, or the model should decide to fetch it, it's a tool. If it's data the user or host attaches as context, it's a resource. If it's a workflow a person starts on purpose, it's a prompt.**

| Feature | Primitive | Why |
|---|---|---|
| `create_note` | Tool | It writes to KV. Anything with a side effect must be a tool: resources and prompts are read-only by design. The model calls it when the user dictates a note. |
| `delete_note` | Tool (`destructiveHint: true`) | It permanently removes data, so it must be a tool, and the annotation lets the host warn or ask before running it. |
| `list_notes` | Tool (read-only) | The model needs to search on its own in the middle of a task ("what did Acme say about pricing?") and pass a `tag` it chose. A choice the model makes, with parameters, is a tool. |
| `get_note` | Tool (read-only) | It returns the same text as the `note://` resource, on purpose. Resources are application-controlled: in most clients the model can't read one itself, only the user or host can attach it. Without this tool the model couldn't open a note it found with `list_notes`. |
| `note://{id}` | Resource (template) | A note is data with a stable address that a person may want to attach to the chat ("use this Acme note"). The host lists the notes in a picker, autocompletes IDs, and attaches the Markdown. Its list is `cacheScope: "private"`, and creating or deleting a note sends `list_changed`. |
| `summarize_notes` | Prompt | It's a ready-made request a manager starts on purpose from the slash menu, with an optional tag. It does nothing itself: it only writes the message, and the model then uses the tools and resources. |

The `list_notes` / `get_note` tools and the `note://` resource deliberately overlap. They show the same data in two ways, one the model controls and one the user or host controls, and neither replaces the other.

### What should move or change

1. **Remove `src/bad-server.ts` from this step.** It's the deliberately bad `handle_data` example from step 2. Nothing imports it here, it isn't served, and its `z.any()` input breaks this repo's "tight schemas" rule. It already lives in step 2, which is where it teaches something.
2. **Add tag autocomplete to the prompt.** Users must type `summarize_notes`'s `tag` from memory. Wrapping the argument with the SDK's `completable()` would suggest the tags that exist, the same way the resource template already autocompletes note IDs.
3. **Paginate `list_notes` and `resources/list` before the data grows.** Both currently return every note in one response. That's fine for a handful of notes, but this repo's rule is to keep responses small. A `cursor` and a page size would fix it, and when the data moves to Neon in step 5 is the natural time to add them.
4. **Don't turn `summarize_notes` into a tool.** A `summarize_notes` tool would make the server call a model or return every note's full text in one response, both worse than letting the model use `list_notes` and `get_note`. If the procedure grows (grouping rules, a house format), it should become a skill in step 10 rather than a longer prompt.
5. **Make `delete_note` confirm first, later.** Its annotation already marks it destructive, but the server doesn't confirm by itself. Step 16 adds an elicitation confirmation for destructive tools, so leave it for then.
6. **Nothing else should switch primitive.** Writes stay tools. The note text stays both a tool and a resource, for the reason above. The summary stays a prompt in this step.
