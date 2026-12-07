/**
 * Fictional demo data. Every name, reference and place below is invented for
 * this example. It stands in for "the system you already have".
 */
export type Status = 'booked' | 'in_transit' | 'delivered' | 'delayed' | 'exception'

export interface ShipmentEvent {
  at: string
  note: string
}

export interface Shipment {
  reference: string
  /** Which company owns the record; the server only shows its own company's rows. */
  companyId: string
  customer: string
  origin: string
  destination: string
  status: Status
  /** Estimated delivery, YYYY-MM-DD. */
  eta: string
  weightKg: number
  /** Assigned driver; null means not yet assigned. */
  driver: string | null
  /** Delivery date, set when status is delivered. */
  deliveredOn?: string
  /** Delivered in full (no short shipment). Set when status is delivered. */
  inFull?: boolean
  /** Invoice raised for this shipment, if any. */
  invoice?: { ref: string; dueOn: string; paid: boolean; amountEur: number }
  events: ShipmentEvent[]
}

/** A fictional rate card. Real systems read this from their own pricing rules. */
export const RATE_CARD = { baseEur: 80, perKgEur: 0.45, fuelSurchargePct: 8 }

export function priceOf(weightKg: number) {
  const weightEur = Math.round(weightKg * RATE_CARD.perKgEur * 100) / 100
  const subtotal = RATE_CARD.baseEur + weightEur
  const fuelSurchargeEur = Math.round(subtotal * RATE_CARD.fuelSurchargePct) / 100
  return { baseEur: RATE_CARD.baseEur, weightEur, fuelSurchargeEur, totalEur: Math.round((subtotal + fuelSurchargeEur) * 100) / 100 }
}

/** The demo "today". Fixed so results are repeatable. */
export const AS_OF = '2026-01-15'

const COMPANIES = ['demo-freight', 'sample-haulage'] as const
const CUSTOMERS = ['Example Retail Ltd', 'Sample Foods Pty', 'Demo Hardware Co', 'Test Textiles BV', 'Mock Pharma GmbH']
const CITIES = ['Rotterdam', 'Hamburg', 'Antwerp', 'Gdansk', 'Lyon', 'Milan', 'Valencia', 'Gothenburg']
const DRIVERS = ['Driver A', 'Driver B', 'Driver C', 'Driver D']
const STATUSES: Status[] = ['booked', 'in_transit', 'delivered', 'delayed', 'exception']

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function buildShipments(): Shipment[] {
  const rows: Shipment[] = []
  for (let i = 0; i < 40; i++) {
    const status = STATUSES[i % STATUSES.length]
    const origin = CITIES[i % CITIES.length]
    const destination = CITIES[(i * 3 + 1) % CITIES.length]
    const eta = addDays(AS_OF, (i % 9) - 4)
    const events: ShipmentEvent[] = [{ at: addDays(eta, -5), note: `Booked from ${origin}` }]
    if (status !== 'booked') events.push({ at: addDays(eta, -3), note: `Departed ${origin}` })
    if (status === 'delivered') events.push({ at: eta, note: `Delivered in ${destination}` })
    if (status === 'delayed') events.push({ at: addDays(eta, -1), note: 'Delayed: carrier capacity' })
    if (status === 'exception') events.push({ at: addDays(eta, -1), note: 'Exception: customs documents incomplete' })
    const weightKg = 120 + ((i * 37) % 900)
    const deliveredOn = status === 'delivered' ? addDays(eta, i % 4 === 0 ? 1 : 0) : undefined
    const invoice =
      status === 'delivered' && i % 3 !== 0
        ? { ref: `INV-${2001 + i}`, dueOn: addDays(deliveredOn as string, 1), paid: i % 4 !== 2, amountEur: priceOf(weightKg).totalEur }
        : undefined
    rows.push({
      reference: `SHP-${1001 + i}`,
      companyId: COMPANIES[i % COMPANIES.length],
      customer: CUSTOMERS[(i + Math.floor(i / 5)) % CUSTOMERS.length],
      origin,
      destination: destination === origin ? CITIES[(i * 3 + 2) % CITIES.length] : destination,
      status,
      eta,
      weightKg,
      driver: status === 'booked' && i % 10 === 0 ? null : DRIVERS[i % DRIVERS.length],
      deliveredOn,
      inFull: status === 'delivered' ? i % 7 !== 0 : undefined,
      invoice,
      events,
    })
  }
  return rows
}
