import { Hono } from 'hono'

import { handleError, handleNotFound } from './middleware/error.js'

export const app = new Hono()

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'tonebox_server',
  })
)

app.notFound(handleNotFound)
app.onError(handleError)
