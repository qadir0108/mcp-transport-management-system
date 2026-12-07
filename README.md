# MCP server for a transport management system (TMS) and logistics: example

A small, working [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server that shows how to put an AI assistant in front of a transport management system (TMS) or logistics shipment tracker **safely**. It exposes a fictional shipment tracker (invented data, in memory) through three read-only tools and one optional, gated write tool.

It is a teaching example, not a production system. It contains no real data, no client code and no credentials.

## What it demonstrates

These are the design rules from the guides [What Is an MCP Server?](https://kamranqadir.com/insights/what-is-an-mcp-server) and [MCP Server vs API](https://kamranqadir.com/insights/mcp-server-vs-api), in about 300 lines of TypeScript:

| Rule | Where it shows up |
|---|---|
| A few business-level tools, not one per endpoint | 3 read tools + 1 optional write tool |
| The MCP layer wraps the existing service layer and reuses its rules | `src/service.ts` holds the rules (company scoping, what "at risk" means); `src/server.ts` only calls it |
| Read-only by default | The write tool is not even registered unless `ALLOW_WRITES=true`, so the model never sees it |
| Descriptions written for the model | Every tool says what it returns, its limits and whether it is read-only |
| Limits and pagination on every list | Page size capped at 25; opaque `nextCursor` for the next page |
| Scoped to the caller | The server only returns the configured company's rows (`COMPANY_ID`); another company's shipment looks like "not found" |
| Confirmation for writes | `add_shipment_note` previews by default and saves only with `confirm=true` |
| An audit log of every call | One JSON line per call (tool, arguments, outcome, time taken) to stderr and, optionally, a file. Long free text is shortened in the log |
| Tool hints | `readOnlyHint` and friends are set so clients can show the right prompts |

## The tools

| Tool | What it does | Writes? |
|---|---|---|
| `search_shipments` | Find shipments by free text and/or status, 1 to 25 per page, with `cursor` paging | No |
| `get_shipment` | Full detail and event history for one reference such as `SHP-1004` | No |
| `list_at_risk_shipments` | Delayed, in exception, or past ETA and not delivered | No |
| `add_shipment_note` | Adds a note. Only exists when `ALLOW_WRITES=true`. `confirm=false` is a preview | Yes (gated) |

## Run it

Needs Node.js 20 or later.

```bash
git clone https://github.com/qadir0108/mcp-transport-management-system-logistics.git
cd mcp-transport-management-system-logistics
npm install
npm test        # builds and runs the tests
npm run build
```

Settings are environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `COMPANY_ID` | `demo-freight` | Whose data to expose (`demo-freight` or `sample-haulage`) |
| `ALLOW_WRITES` | off | `true` registers the write tool |
| `AUDIT_LOG` | none | File to append the audit log to (it always goes to stderr too) |

### Claude Code

```bash
claude mcp add shipments-example -- node /full/path/to/mcp-transport-management-system-logistics/dist/index.js
```

### Claude Desktop

Add this to `claude_desktop_config.json` (Settings, Developer, Edit Config), then restart the app:

```json
{
  "mcpServers": {
    "shipments-example": {
      "command": "node",
      "args": ["/full/path/to/mcp-transport-management-system-logistics/dist/index.js"],
      "env": { "AUDIT_LOG": "/full/path/to/audit.log" }
    }
  }
}
```

On Windows use a path such as `C:\Users\you\mcp-transport-management-system-logistics\dist\index.js`.

Then ask: "Which shipments are at risk today?" or "Show me SHP-1004."

To try the write path, add `"ALLOW_WRITES": "true"` to `env`, and ask: "Add a note to SHP-1001: call the consignee." The assistant should show a preview and ask before saving.

## Tests

`npm test` runs six tests through a real MCP client and server connected in memory. They check that only read tools are listed by default and are marked read-only, that paging and the page limit work, that data is scoped to one company, that missing references return an error, that every call (including failures) is audited, and that the write tool is absent until enabled and changes nothing without `confirm=true`.

## Using this for a real system

Replace the in-memory data with a call to your existing API or service layer, and replace `COMPANY_ID` with the signed-in user's own permissions, checked on every call. Start with three to five read-only tools over one system, measure the value, then add write tools one at a time. Never give the server a broad service login.

If you want help doing that, see [MCP server development consulting](https://kamranqadir.com/consulting/ai-automation/mcp-server-development).

## Licence

MIT. See [LICENSE](LICENSE).
