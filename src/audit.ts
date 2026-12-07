import { appendFileSync } from 'node:fs'

export interface AuditRecord {
  ts: string
  tool: string
  /** Arguments as received. Free text is shortened so the log never holds long content. */
  args: Record<string, unknown>
  outcome: 'ok' | 'preview' | 'write' | 'error'
  resultCount?: number
  ms: number
  message?: string
}

export type AuditSink = (record: AuditRecord) => void

/** Writes one JSON line per call to stderr (stdout belongs to the MCP protocol) and, if given, a file. */
export function fileAndStderrSink(path?: string): AuditSink {
  return (record) => {
    const line = JSON.stringify(record)
    process.stderr.write(`${line}\n`)
    if (path) appendFileSync(path, `${line}\n`)
  }
}

export function shorten(args: Record<string, unknown>, max = 80): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(args)) {
    out[k] = typeof v === 'string' && v.length > max ? `${v.slice(0, max)}... (${v.length} chars)` : v
  }
  return out
}
