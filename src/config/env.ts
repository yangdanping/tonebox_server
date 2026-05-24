import path from 'node:path'

import { config } from 'dotenv'

type EnvSource = {
  HOST?: string
  PORT?: string
}

export type ServerConfig = {
  host: string
  port: number
}

export function getEnvFileName(nodeEnv = process.env.NODE_ENV) {
  return nodeEnv === 'production' ? '.env.production' : '.env.development'
}

export function loadRuntimeEnv() {
  config({
    path: path.resolve(process.cwd(), getEnvFileName()),
    override: false,
    quiet: true,
  })
}

export function getServerConfig(env: EnvSource = process.env): ServerConfig {
  const port = Number(env.PORT ?? 3001)

  if (!Number.isInteger(port) || port <= 0) {
    throw new Error('PORT must be a positive integer')
  }

  return {
    host: env.HOST ?? '127.0.0.1',
    port,
  }
}
