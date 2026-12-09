import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { buildShipments } from './data.js'
import { type AuditSink, shorten } from './audit.js'
import { DEFAULT_LIMIT, MAX_LIMIT, ShipmentService, summarise } from './service.js'

export interface ServerOptions {
  /** Which company's data this server may show. Real systems derive this from the signed-in user. */
  companyId?: string
  /** Write tools are not even registered unless this is true. */
  allowWrites?: boolean
  audit: AuditSink
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean }

const json = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] })
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true })

export function createServer(options: ServerOptions): McpServer {
  const companyId = options.companyId ?? 'demo-freight'
  const service = new ShipmentService(buildShipments(), companyId)
  const server = new McpServer({
    name: 'mcp-transport-management-system',
    title: 'Transport management system MCP server (example by Kamran Qadir)',
    version: '1.0.0',
    websiteUrl: 'https://kamranqadir.com/consulting/ai-automation/mcp-server-development',
  })

  /** Every call is logged, whatever the outcome. */
  function audited<A extends Record<string, unknown>>(
    tool: string,
    handler: (args: A) => { result: ToolResult; outcome?: 'ok' | 'preview' | 'write'; count?: number },
  ) {
    return async (args: A): Promise<ToolResult> => {
      const started = Date.now()
      try {
        const { result, outcome = 'ok', count } = handler(args)
        options.audit({
          ts: new Date().toISOString(),
          tool,
          args: shorten(args),
          outcome: result.isError ? 'error' : outcome,
          resultCount: count,
          ms: Date.now() - started,
          message: result.isError ? result.content[0].text : undefined,
        })
        return result
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        options.audit({ ts: new Date().toISOString(), tool, args: shorten(args), outcome: 'error', ms: Date.now() - started, message })
        return fail('The request failed. Nothing was changed.')
      }
    }
  }

  server.registerTool(
    'search_shipments',
    {
      title: 'Search shipments',
      description:
        `Find shipments for the current company by free text (reference, customer, origin or destination) and/or status. ` +
        `Returns at most ${MAX_LIMIT} summaries per call (default ${DEFAULT_LIMIT}); if "nextCursor" is present, pass it back as "cursor" for the next page. ` +
        `Use get_shipment for full detail on one shipment. Read-only.`,
      inputSchema: {
        text: z.string().max(100).optional().describe('Reference, customer or place name to match, e.g. "SHP-1004" or "Rotterdam".'),
        status: z.enum(['booked', 'in_transit', 'delivered', 'delayed', 'exception']).optional().describe('Only shipments in this status.'),
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`Page size, 1 to ${MAX_LIMIT}. Default ${DEFAULT_LIMIT}.`),
        cursor: z.string().max(40).optional().describe('The "nextCursor" value from the previous page.'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('search_shipments', (args: { text?: string; status?: 'booked' | 'in_transit' | 'delivered' | 'delayed' | 'exception'; limit?: number; cursor?: string }) => {
      const page = service.search(args)
      return {
        result: json({ total: page.total, returned: page.items.length, nextCursor: page.nextCursor, shipments: page.items.map(summarise) }),
        count: page.items.length,
      }
    }),
  )

  server.registerTool(
    'get_shipment',
    {
      title: 'Get one shipment',
      description:
        'Full detail for one shipment by its reference (for example "SHP-1004"), including its event history. ' +
        'Returns an error if the reference does not exist for the current company. Read-only.',
      inputSchema: {
        reference: z.string().min(3).max(20).describe('The shipment reference, e.g. "SHP-1004".'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('get_shipment', (args: { reference: string }) => {
      const row = service.get(args.reference)
      if (!row) return { result: fail(`No shipment "${args.reference}" found.`) }
      return { result: json({ ...summarise(row), events: row.events }), count: 1 }
    }),
  )

  server.registerTool(
    'list_at_risk_shipments',
    {
      title: 'List at-risk shipments',
      description:
        'Shipments that need attention today: delayed, in exception, or past their estimated delivery date and not delivered. ' +
        `Returns at most ${MAX_LIMIT} (default ${DEFAULT_LIMIT}) and the total count. Read-only.`,
      inputSchema: {
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`How many to return, 1 to ${MAX_LIMIT}. Default ${DEFAULT_LIMIT}.`),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('list_at_risk_shipments', (args: { limit?: number }) => {
      const page = service.atRisk(args.limit)
      return { result: json({ total: page.total, returned: page.items.length, shipments: page.items.map(summarise) }), count: page.items.length }
    }),
  )

  server.registerTool(
    'check_dispatch_board',
    {
      title: 'Check the dispatch board',
      description:
        "Today's board: shipments due today that are not yet delivered, shipments with no driver assigned, and the number of shipments in each status. " +
        `Lists return at most ${MAX_LIMIT} rows (default ${DEFAULT_LIMIT}) plus the full count. Read-only.`,
      inputSchema: {
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`Rows per list, 1 to ${MAX_LIMIT}. Default ${DEFAULT_LIMIT}.`),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('check_dispatch_board', (args: { limit?: number }) => {
      const b = service.dispatchBoard(args.limit)
      return {
        result: json({ date: b.date, countsByStatus: b.counts, dueToday: { total: b.dueTodayTotal, shipments: b.dueToday.map(summarise) }, unassigned: { total: b.unassignedTotal, shipments: b.unassigned.map(summarise) } }),
        count: b.dueToday.length + b.unassigned.length,
      }
    }),
  )

  server.registerTool(
    'explain_shipment_price',
    {
      title: 'Explain a shipment price',
      description:
        'Shows how the price of one shipment is made up (base charge, weight charge, fuel surcharge, total) and the rate card used, so a person can check or explain a quote. ' +
        'Returns an error if the reference does not exist for the current company. Read-only.',
      inputSchema: { reference: z.string().min(3).max(20).describe('The shipment reference, e.g. "SHP-1004".') },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('explain_shipment_price', (args: { reference: string }) => {
      const row = service.get(args.reference)
      if (!row) return { result: fail(`No shipment "${args.reference}" found.`) }
      return { result: json({ reference: row.reference, customer: row.customer, ...service.price(row), currency: 'EUR (fictional)' }), count: 1 }
    }),
  )

  server.registerTool(
    'find_revenue_leakage',
    {
      title: 'Find revenue leakage',
      description:
        'Shipments that were delivered but never invoiced, with the amount that is unbilled. Use it to catch work that has been done and not charged. ' +
        `Returns at most ${MAX_LIMIT} (default ${DEFAULT_LIMIT}) plus the total count and total value. Read-only.`,
      inputSchema: { limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`How many to return, 1 to ${MAX_LIMIT}. Default ${DEFAULT_LIMIT}.`) },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('find_revenue_leakage', (args: { limit?: number }) => {
      const r = service.revenueLeakage(args.limit)
      return {
        result: json({ total: r.total, unbilledEur: r.unbilledEur, shipments: r.items.map((x) => ({ ...summarise(x), unbilledEur: service.price(x).totalEur })) }),
        count: r.items.length,
      }
    }),
  )

  server.registerTool(
    'get_customer_balance',
    {
      title: 'Get a customer balance',
      description:
        'What one customer owes: outstanding and overdue amounts and the unpaid invoices. Give part of the customer name. ' +
        'If the name matches no customer, or more than one, it returns the matching names instead of guessing. Read-only.',
      inputSchema: { customer: z.string().min(1).max(60).describe('Customer name or part of it, e.g. "Sample Foods".') },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('get_customer_balance', (args: { customer: string }) => {
      const b = service.customerBalance(args.customer)
      if (b.names.length === 0) return { result: fail(`No customer matching "${args.customer}" has invoices.`) }
      if (b.names.length > 1) return { result: json({ ambiguous: true, matches: b.names, next: 'Ask which customer is meant, then call again with the full name.' }), count: 0 }
      return { result: json(b), count: 1 }
    }),
  )

  server.registerTool(
    'get_difot',
    {
      title: 'Get DIFOT (delivered in full, on time)',
      description:
        'Delivery performance for delivered shipments: the share delivered on or before the estimated date, the share delivered in full, and the share that were both (DIFOT), ' +
        'with the shipments that missed and why. Read-only.',
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('get_difot', () => {
      const d = service.difot()
      return { result: json(d), count: d.missed.length }
    }),
  )

  server.registerTool(
    'review_daily_operations',
    {
      title: 'Review the day',
      description:
        'A one-screen summary of the day for the current company: active shipments, how many are at risk or due today, how many have no driver, ' +
        'delivered-but-not-invoiced count and value, and DIFOT. Start here, then use the other tools to drill into any number. Read-only.',
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('review_daily_operations', () => {
      return { result: json(service.dailyReview()), count: 1 }
    }),
  )

  server.registerTool(
    'investigate_shipment',
    {
      title: 'Investigate a shipment',
      description:
        'Everything needed to answer "what is going on with this shipment?": status, driver, event history, why it needs attention (if it does), price and invoice. ' +
        'Returns an error if the reference does not exist for the current company. Read-only.',
      inputSchema: { reference: z.string().min(3).max(20).describe('The shipment reference, e.g. "SHP-1004".') },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    audited('investigate_shipment', (args: { reference: string }) => {
      const row = service.get(args.reference)
      if (!row) return { result: fail(`No shipment "${args.reference}" found.`) }
      const reasons = service.riskReasons(row)
      return {
        result: json({ ...summarise(row), needsAttention: reasons.length > 0, reasons, events: row.events, price: service.price(row), invoice: row.invoice ?? null }),
        count: 1,
      }
    }),
  )

  if (options.allowWrites) {
    server.registerTool(
      'add_shipment_note',
      {
        title: 'Add a note to a shipment',
        description:
          'WRITES DATA. Adds a short note to a shipment history. Call it first with confirm=false (the default) to get a preview and nothing changes; ' +
          'only call it again with confirm=true after the person has seen the preview and said yes.',
        inputSchema: {
          reference: z.string().min(3).max(20).describe('The shipment reference, e.g. "SHP-1004".'),
          note: z.string().min(1).max(300).describe('The note text, plain text, up to 300 characters.'),
          confirm: z.boolean().optional().describe('false or omitted: preview only. true: save the note. Set true only after the person approves.'),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      audited('add_shipment_note', (args: { reference: string; note: string; confirm?: boolean }) => {
        const row = service.get(args.reference)
        if (!row) return { result: fail(`No shipment "${args.reference}" found.`) }
        if (!args.confirm) {
          return {
            result: json({ preview: true, changed: false, wouldAdd: args.note, to: row.reference, next: 'Ask the person to approve, then call again with confirm=true.' }),
            outcome: 'preview',
            count: 0,
          }
        }
        service.addNote(args.reference, args.note)
        return { result: json({ preview: false, changed: true, added: args.note, to: row.reference }), outcome: 'write', count: 1 }
      }),
    )
  }

  return server
}
