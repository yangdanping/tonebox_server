import pg from 'pg'

import { loadRuntimeEnv } from '../config/env.js'

loadRuntimeEnv()

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
})
