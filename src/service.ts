import { AS_OF, type Shipment, type Status } from './data.js'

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
    reference: r.reference,
    customer: r.customer,
    route: `${r.origin} to ${r.destination}`,
    status: r.status,
    eta: r.eta,
    weightKg: r.weightKg,
  }
}
