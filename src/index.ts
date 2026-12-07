#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { fileAndStderrSink } from './audit.js'
import { createServer } from './server.js'

// Configuration comes from environment variables so a client can set it in its config file.
//   COMPANY_ID    which company's data to expose (demo-freight or sample-haulage)
//   ALLOW_WRITES  "true" registers the write tool (off by default)
//   AUDIT_LOG     optional file path; every call is also written to stderr
const server = createServer({
  companyId: process.env.COMPANY_ID,
  allowWrites: process.env.ALLOW_WRITES === 'true',
  audit: fileAndStderrSink(process.env.AUDIT_LOG),
})

await server.connect(new StdioServerTransport())
process.stderr.write('mcp-transport-management-system-logistics running on stdio\n')
