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
  events: ShipmentEvent[]
}

/** The demo "today". Fixed so results are repeatable. */
export const AS_OF = '2026-01-15'

const COMPANIES = ['demo-freight', 'sample-haulage'] as const
const CUSTOMERS = ['Example Retail Ltd', 'Sample Foods Pty', 'Demo Hardware Co', 'Test Textiles BV', 'Mock Pharma GmbH']
const CITIES = ['Rotterdam', 'Hamburg', 'Antwerp', 'Gdansk', 'Lyon', 'Milan', 'Valencia', 'Gothenburg']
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
    rows.push({
      reference: `SHP-${1001 + i}`,
      companyId: COMPANIES[i % COMPANIES.length],
      customer: CUSTOMERS[i % CUSTOMERS.length],
      origin,
      destination: destination === origin ? CITIES[(i * 3 + 2) % CITIES.length] : destination,
      status,
      eta,
      weightKg: 120 + ((i * 37) % 900),
      events,
    })
  }
  return rows
}
