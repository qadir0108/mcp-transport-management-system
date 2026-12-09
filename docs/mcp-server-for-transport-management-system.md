# How to build an MCP server for a transport management system (TMS)

By [Kamran Qadir](https://kamranqadir.com), founder of [Transynq](https://transynq.io), a transport management platform. This page explains the design behind the example in this repository. The code is in [`src/`](../src); the tool list is in the [README](../README.md#the-tools).

## What you are building

A Model Context Protocol (MCP) server that lets an AI assistant such as Claude Desktop, Claude Code or Cursor answer operations questions from your TMS: which deliveries are at risk, what is on the dispatch board, what a customer owes, why a shipment is priced the way it is, which delivered jobs were never invoiced, and how delivery in full and on time (DIFOT) looks.

## Six rules that make it safe

1. **Few, business-level tools.** One tool per operations question, not one per endpoint. This example has 10 read-only tools and one optional write tool.
2. **Wrap the service layer.** The MCP layer calls the rules you already have (company scoping, what "at risk" means) instead of copying them. See `src/service.ts` and `src/server.ts`.
3. **Read-only by default.** The write tool is not registered unless `ALLOW_WRITES=true`, so the model never sees it.
4. **Limits on every list.** Page size is capped at 25 and the next page is requested with an opaque cursor.
5. **Scope to the caller.** The server returns only the configured company's rows; another company's shipment looks like "not found". In a real system this is the signed-in user's own permissions, checked on every call.
6. **Audit every call.** One JSON line per call with the tool, arguments, outcome and time taken.

## Questions to start with

| Question | Tool |
|---|---|
| Give me a summary of today. | `review_daily_operations` |
| Which deliveries are at risk? | `list_at_risk_shipments` |
| What is on the dispatch board, and which jobs have no driver? | `check_dispatch_board` |
| What is going on with SHP-1003? | `investigate_shipment` |
| Why is SHP-1001 priced the way it is? | `explain_shipment_price` |
| Which delivered jobs have we never invoiced? | `find_revenue_leakage` |
| What does a customer owe, and what is overdue? | `get_customer_balance` |
| How did we do on delivery in full and on time? | `get_difot` |

## From example to production

Replace the in-memory data with calls to your own API or service layer, replace `COMPANY_ID` with the signed-in user's permissions, start with three to five read-only tools, measure the value, and add write tools one at a time behind a confirmation step. Never give the server a broad service login.

Transynq's own MCP server follows the same approach with 26 read-only, permission-checked tools on live TMS data: [Transynq MCP server](https://kamranqadir.com/projects/transynq-mcp-server).

## Further reading

- [What Is an MCP Server?](https://kamranqadir.com/insights/what-is-an-mcp-server)
- [MCP Server vs API](https://kamranqadir.com/insights/mcp-server-vs-api)
- [EDI vs API in logistics](https://kamranqadir.com/insights/edi-vs-api-in-logistics)
- [MCP server development consulting](https://kamranqadir.com/consulting/ai-automation/mcp-server-development)
- [Transportation and logistics software consulting](https://kamranqadir.com/consulting/industries/transportation-logistics)

Need an MCP server for your TMS, ERP, CRM or SQL Server database? [Get in touch via kamranqadir.com](https://kamranqadir.com).
