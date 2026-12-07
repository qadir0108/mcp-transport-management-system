import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../server.js'
import type { AuditRecord } from '../audit.js'

async function connect(opts: { companyId?: string; allowWrites?: boolean } = {}) {
  const log: AuditRecord[] = []
  const server = createServer({ ...opts, audit: (r) => log.push(r) })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  return { client, log }
}

const text = (res: unknown) => (res as { content: { text: string }[] }).content[0].text
const isError = (res: unknown) => Boolean((res as { isError?: boolean }).isError)

test('lists only the read-only tools by default', async () => {
  const { client } = await connect()
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((t) => t.name).sort(), ['check_dispatch_board', 'explain_shipment_price', 'find_revenue_leakage', 'get_customer_balance', 'get_difot', 'get_shipment', 'investigate_shipment', 'list_at_risk_shipments', 'review_daily_operations', 'search_shipments'])
  for (const t of tools) {
    assert.equal(t.annotations?.readOnlyHint, true, `${t.name} should be marked read-only`)
    assert.ok((t.description ?? '').length > 40, `${t.name} needs a real description`)
  }
})

test('search paginates with a cursor and never exceeds the page limit', async () => {
  const { client } = await connect()
  const first = JSON.parse(text(await client.callTool({ name: 'search_shipments', arguments: { limit: 7 } })))
  assert.equal(first.returned, 7)
  assert.equal(first.total, 20)
  assert.ok(first.nextCursor)
  const second = JSON.parse(text(await client.callTool({ name: 'search_shipments', arguments: { limit: 7, cursor: first.nextCursor } })))
  assert.equal(second.returned, 7)
  assert.notEqual(second.shipments[0].reference, first.shipments[0].reference)
  const tooBig = await client.callTool({ name: 'search_shipments', arguments: { limit: 500 } })
  assert.ok(isError(tooBig), 'a limit above the maximum is rejected')
})

test('data is scoped to the configured company', async () => {
  const a = await connect({ companyId: 'demo-freight' })
  const b = await connect({ companyId: 'sample-haulage' })
  const refsA = JSON.parse(text(await a.client.callTool({ name: 'search_shipments', arguments: { limit: 25 } }))).shipments.map((s: { reference: string }) => s.reference)
  const refsB = JSON.parse(text(await b.client.callTool({ name: 'search_shipments', arguments: { limit: 25 } }))).shipments.map((s: { reference: string }) => s.reference)
  assert.equal(refsA.filter((r: string) => refsB.includes(r)).length, 0)
  const other = await a.client.callTool({ name: 'get_shipment', arguments: { reference: refsB[0] } })
  assert.ok(isError(other), 'another company\'s shipment is not visible')
})

test('get_shipment and list_at_risk_shipments return sensible data', async () => {
  const { client } = await connect()
  const risk = JSON.parse(text(await client.callTool({ name: 'list_at_risk_shipments', arguments: {} })))
  assert.ok(risk.total > 0)
  assert.ok(risk.shipments.every((s: { status: string; eta: string }) => s.status === 'delayed' || s.status === 'exception' || s.eta < '2026-01-15'))
  const one = JSON.parse(text(await client.callTool({ name: 'get_shipment', arguments: { reference: risk.shipments[0].reference.toLowerCase() } })))
  assert.equal(one.reference, risk.shipments[0].reference)
  assert.ok(Array.isArray(one.events) && one.events.length > 0)
  assert.ok(isError(await client.callTool({ name: 'get_shipment', arguments: { reference: 'SHP-0000' } })))
})

test('every call is audited, including failures', async () => {
  const { client, log } = await connect()
  await client.callTool({ name: 'search_shipments', arguments: { text: 'rotterdam' } })
  await client.callTool({ name: 'get_shipment', arguments: { reference: 'SHP-0000' } })
  assert.equal(log.length, 2)
  assert.deepEqual(log.map((l) => [l.tool, l.outcome]), [['search_shipments', 'ok'], ['get_shipment', 'error']])
  assert.ok(log.every((l) => typeof l.ms === 'number' && l.ts))
})

test('write tool is absent unless allowed, and needs confirm=true when allowed', async () => {
  const off = await connect()
  const res = await off.client.callTool({ name: 'add_shipment_note', arguments: { reference: 'SHP-1001', note: 'x', confirm: true } })
  assert.ok(isError(res), 'tool does not exist when writes are off')

  const on = await connect({ allowWrites: true })
  const { tools } = await on.client.listTools()
  assert.ok(tools.some((t) => t.name === 'add_shipment_note'))
  const before = JSON.parse(text(await on.client.callTool({ name: 'get_shipment', arguments: { reference: 'SHP-1001' } }))).events.length

  const preview = JSON.parse(text(await on.client.callTool({ name: 'add_shipment_note', arguments: { reference: 'SHP-1001', note: 'Call the consignee' } })))
  assert.equal(preview.changed, false)
  const afterPreview = JSON.parse(text(await on.client.callTool({ name: 'get_shipment', arguments: { reference: 'SHP-1001' } }))).events.length
  assert.equal(afterPreview, before, 'preview must not change data')

  const saved = JSON.parse(text(await on.client.callTool({ name: 'add_shipment_note', arguments: { reference: 'SHP-1001', note: 'Call the consignee', confirm: true } })))
  assert.equal(saved.changed, true)
  const afterSave = JSON.parse(text(await on.client.callTool({ name: 'get_shipment', arguments: { reference: 'SHP-1001' } }))).events.length
  assert.equal(afterSave, before + 1)
  assert.deepEqual(on.log.filter((l) => l.tool === 'add_shipment_note').map((l) => l.outcome), ['preview', 'write'])
})

test('the logistics views answer the usual operations questions', async () => {
  const { client } = await connect()
  const call = async (name: string, args: Record<string, unknown> = {}) => JSON.parse(text(await client.callTool({ name, arguments: args })))

  const review = await call('review_daily_operations')
  assert.equal(review.shipments, 20)
  assert.ok(review.difotPct >= 0 && review.difotPct <= 100)

  const board = await call('check_dispatch_board', { limit: 3 })
  assert.ok(board.dueToday.shipments.length <= 3)
  assert.ok(board.unassigned.total >= 0)

  const leak = await call('find_revenue_leakage')
  assert.equal(leak.total, leak.shipments.length)
  assert.ok(leak.unbilledEur > 0)

  const difot = await call('get_difot')
  assert.ok(difot.delivered > 0)
  assert.ok(difot.difotPct <= difot.onTimePct && difot.difotPct <= difot.inFullPct)

  const price = await call('explain_shipment_price', { reference: 'SHP-1001' })
  assert.equal(Math.round((price.baseEur + price.weightEur + price.fuelSurchargeEur) * 100) / 100, price.totalEur)

  const one = await call('investigate_shipment', { reference: 'SHP-1003' })
  assert.equal(one.reference, 'SHP-1003')
  assert.ok(Array.isArray(one.reasons))
})

test('customer balance asks instead of guessing on an ambiguous or unknown name', async () => {
  const { client } = await connect()
  const unknown = await client.callTool({ name: 'get_customer_balance', arguments: { customer: 'Nobody Ltd' } })
  assert.ok(isError(unknown))
  const ambiguous = JSON.parse(text(await client.callTool({ name: 'get_customer_balance', arguments: { customer: 'e' } })))
  assert.equal(ambiguous.ambiguous, true)
  assert.ok(ambiguous.matches.length > 1)
})
