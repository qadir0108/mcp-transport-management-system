import { AS_OF, RATE_CARD, priceOf, type Shipment, type Status } from './data.js'

/**
 * The "existing service layer". The MCP tools below call these functions and
 * add nothing of their own to the rules: company scoping and the at-risk
 * definition live here, exactly as they would in your real API.
 */
export const MAX_LIMIT = 25
export const DEFAULT_LIMIT = 10

export interface Page<T> {
  items: T[]
  total: number
  nextCursor?: string
}

export class ShipmentService {
  constructor(
    private readonly rows: Shipment[],
    private readonly companyId: string,
  ) {}

  private visible(): Shipment[] {
    return this.rows.filter((r) => r.companyId === this.companyId)
  }

  search(opts: { text?: string; status?: Status; limit?: number; cursor?: string }): Page<Shipment> {
    const limit = Math.min(Math.max(opts.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT)
    const offset = decodeCursor(opts.cursor)
    const text = opts.text?.trim().toLowerCase()
    const matches = this.visible().filter(
      (r) =>
        (!opts.status || r.status === opts.status) &&
        (!text ||
          [r.reference, r.customer, r.origin, r.destination].some((v) => v.toLowerCase().includes(text))),
    )
    const items = matches.slice(offset, offset + limit)
    const next = offset + limit
    return { items, total: matches.length, nextCursor: next < matches.length ? encodeCursor(next) : undefined }
  }

  get(reference: string): Shipment | undefined {
    return this.visible().find((r) => r.reference.toLowerCase() === reference.trim().toLowerCase())
  }

  /** At risk = delayed or in exception, or past its ETA and not delivered. */
  atRisk(limit?: number): Page<Shipment> {
    const cap = Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT)
    const all = this.visible().filter(
      (r) => r.status === 'delayed' || r.status === 'exception' || (r.status !== 'delivered' && r.eta < AS_OF),
    )
    return { items: all.slice(0, cap), total: all.length, nextCursor: undefined }
  }

  private isAtRisk(r: Shipment): boolean {
    return r.status === 'delayed' || r.status === 'exception' || (r.status !== 'delivered' && r.eta < AS_OF)
  }

  /** Why a shipment needs attention, in plain words. Empty when it does not. */
  riskReasons(r: Shipment): string[] {
    const reasons: string[] = []
    if (r.status === 'delayed') reasons.push('Marked delayed')
    if (r.status === 'exception') reasons.push('In exception')
    if (r.status !== 'delivered' && r.eta < AS_OF) reasons.push(`Past its ETA of ${r.eta}`)
    if (r.driver === null && r.status !== 'delivered') reasons.push('No driver assigned')
    if (r.status === 'delivered' && !r.invoice) reasons.push('Delivered but not invoiced')
    return reasons
  }

  /** Today's board: what is due today, what has no driver, and the count in each status. */
  dispatchBoard(limit?: number) {
    const cap = Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT)
    const rows = this.visible()
    const dueToday = rows.filter((r) => r.eta === AS_OF && r.status !== 'delivered')
    const unassigned = rows.filter((r) => r.driver === null && r.status !== 'delivered')
    const counts: Record<string, number> = {}
    for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1
    return { date: AS_OF, counts, dueToday: dueToday.slice(0, cap), dueTodayTotal: dueToday.length, unassigned: unassigned.slice(0, cap), unassignedTotal: unassigned.length }
  }

  price(r: Shipment) {
    return { ...priceOf(r.weightKg), rateCard: RATE_CARD, weightKg: r.weightKg }
  }

  /** Delivered shipments with no invoice: work done but not billed. */
  revenueLeakage(limit?: number) {
    const cap = Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT)
    const all = this.visible().filter((r) => r.status === 'delivered' && !r.invoice)
    const totalEur = Math.round(all.reduce((sum, r) => sum + priceOf(r.weightKg).totalEur, 0) * 100) / 100
    return { total: all.length, unbilledEur: totalEur, items: all.slice(0, cap) }
  }

  /** What one customer owes: unpaid invoices, and which of them are past due. */
  customerBalance(customer: string) {
    const needle = customer.trim().toLowerCase()
    const rows = this.visible().filter((r) => r.customer.toLowerCase().includes(needle) && r.invoice)
    const names = [...new Set(rows.map((r) => r.customer))]
    if (names.length !== 1) return { names }
    const unpaid = rows.filter((r) => r.invoice && !r.invoice.paid)
    const overdue = unpaid.filter((r) => (r.invoice as NonNullable<Shipment['invoice']>).dueOn < AS_OF)
    const sum = (list: Shipment[]) => Math.round(list.reduce((t, r) => t + (r.invoice?.amountEur ?? 0), 0) * 100) / 100
    return {
      names,
      customer: names[0],
      invoiced: rows.length,
      outstandingEur: sum(unpaid),
      overdueEur: sum(overdue),
      unpaidInvoices: unpaid.map((r) => ({ invoice: r.invoice?.ref, shipment: r.reference, amountEur: r.invoice?.amountEur, dueOn: r.invoice?.dueOn, overdue: (r.invoice?.dueOn ?? '') < AS_OF })),
    }
  }

  /** Delivered in full and on time: the share of delivered shipments that met both. */
  difot() {
    const delivered = this.visible().filter((r) => r.status === 'delivered')
    const onTime = delivered.filter((r) => (r.deliveredOn ?? '9999') <= r.eta)
    const inFull = delivered.filter((r) => r.inFull)
    const both = delivered.filter((r) => (r.deliveredOn ?? '9999') <= r.eta && r.inFull)
    const pct = (n: number) => (delivered.length ? Math.round((n / delivered.length) * 1000) / 10 : null)
    return {
      delivered: delivered.length,
      onTimePct: pct(onTime.length),
      inFullPct: pct(inFull.length),
      difotPct: pct(both.length),
      missed: delivered.filter((r) => !((r.deliveredOn ?? '9999') <= r.eta && r.inFull)).map((r) => ({ reference: r.reference, late: (r.deliveredOn ?? '') > r.eta, short: !r.inFull })),
    }
  }

  /** One-screen summary of the day, built from the other views. */
  dailyReview() {
    const rows = this.visible()
    const leak = this.revenueLeakage(1)
    return {
      date: AS_OF,
      shipments: rows.length,
      active: rows.filter((r) => r.status !== 'delivered').length,
      atRisk: rows.filter((r) => this.isAtRisk(r)).length,
      dueToday: rows.filter((r) => r.eta === AS_OF && r.status !== 'delivered').length,
      unassigned: rows.filter((r) => r.driver === null && r.status !== 'delivered').length,
      deliveredNotInvoiced: leak.total,
      unbilledEur: leak.unbilledEur,
      difotPct: this.difot().difotPct,
    }
  }

  addNote(reference: string, note: string): Shipment | undefined {
    const row = this.get(reference)
    if (!row) return undefined
    row.events.push({ at: AS_OF, note: `Note: ${note}` })
    return row
  }
}

function encodeCursor(offset: number): string {
  return Buffer.from(String(offset)).toString('base64url')
}

function decodeCursor(cursor?: string): number {
  if (!cursor) return 0
  const n = Number.parseInt(Buffer.from(cursor, 'base64url').toString(), 10)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

export function summarise(r: Shipment) {
  return {
    driver: r.driver ?? 'unassigned',
    reference: r.reference,
    customer: r.customer,
    route: `${r.origin} to ${r.destination}`,
    status: r.status,
    eta: r.eta,
    weightKg: r.weightKg,
  }
}
