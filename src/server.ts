import { serve } from '@hono/node-server'

import { createApp } from './app.js'
import { getServerConfig, loadRuntimeEnv } from './config/env.js'

loadRuntimeEnv()

const { host, port } = getServerConfig()
const app = createApp()

const server = serve({ fetch: app.fetch, hostname: host, port }, () => {
  console.log(`ToneBox API listening on http://${host}:${port}`)
})

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`ToneBox API could not start: ${host}:${port} is already in use`)
    process.exit(1)
  }

  throw error
})
