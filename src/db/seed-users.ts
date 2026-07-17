import bcrypt from 'bcryptjs'
import type { PoolClient } from 'pg'

type SeedEnv = {
  NODE_ENV?: string
  SEED_USER_PASSWORD?: string
}

export function assertSeedEnvironment(env: SeedEnv = process.env) {
  if (env.NODE_ENV !== 'development') {
    throw new Error('Seed is only allowed in development')
  }
}

export function getSeedUserPassword(env: SeedEnv = process.env) {
  const password = env.SEED_USER_PASSWORD?.trim()

  if (!password) {
    throw new Error('SEED_USER_PASSWORD is required')
  }

  if (password.length < 12) {
    throw new Error('SEED_USER_PASSWORD must be at least 12 characters')
  }

  return password
}

export async function seedUser(
  client: PoolClient,
  username: string,
  role: 'admin' | 'customer',
  displayName: string,
  password: string
) {
  const existingUser = await client.query<{ id: string }>('select id from users where lower(username) = lower($1)', [username])

  if (existingUser.rows[0]) {
    await client.query('update users set role = $1 where id = $2', [role, existingUser.rows[0].id])
    await client.query(
      'insert into user_profiles (user_id, display_name) values ($1, $2) on conflict (user_id) do update set display_name = excluded.display_name',
      [existingUser.rows[0].id, displayName]
    )
    return
  }

  const passwordHash = await bcrypt.hash(password, 10)
  const insertedUser = await client.query<{ id: string }>(
    'insert into users (username, password_hash, role) values ($1, $2, $3) returning id',
    [username, passwordHash, role]
  )
  await client.query('insert into user_profiles (user_id, display_name) values ($1, $2)', [insertedUser.rows[0].id, displayName])
}
