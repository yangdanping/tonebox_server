import type { Pool } from 'pg'

import { pool } from '../../db/pool.js'
import type { AuthUser, LoginUser } from './auth.types.js'

export interface AuthRepository {
  findLoginUser(username: string): Promise<LoginUser | null>
  createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void>
  findUserBySessionHash(tokenHash: string, now: Date): Promise<AuthUser | null>
  deleteSession(tokenHash: string): Promise<void>
}

type LoginRow = {
  id: string
  username: string
  role: 'admin' | 'customer'
  display_name: string
  password_hash: string
}

type AuthUserRow = Omit<LoginRow, 'password_hash'>

function toAuthUser(row: AuthUserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    displayName: row.display_name,
  }
}

export function createPostgresAuthRepository(database: Pool = pool): AuthRepository {
  return {
    async findLoginUser(username) {
      const result = await database.query<LoginRow>(
        `select
           u.id::text as id,
           u.username,
           u.role,
           coalesce(up.display_name, u.username) as display_name,
           u.password_hash
         from users u
         left join user_profiles up on up.user_id = u.id
         where lower(u.username) = lower($1)
         limit 1`,
        [username]
      )
      const row = result.rows[0]

      return row ? { ...toAuthUser(row), passwordHash: row.password_hash } : null
    },

    async createSession(userId, tokenHash, expiresAt) {
      await database.query(
        `insert into sessions (user_id, session_token_hash, expires_at)
         values ($1, $2, $3)`,
        [userId, tokenHash, expiresAt]
      )
    },

    async findUserBySessionHash(tokenHash, now) {
      const result = await database.query<AuthUserRow>(
        `select
           u.id::text as id,
           u.username,
           u.role,
           coalesce(up.display_name, u.username) as display_name
         from sessions s
         join users u on u.id = s.user_id
         left join user_profiles up on up.user_id = u.id
         where s.session_token_hash = $1
           and s.expires_at > $2
         limit 1`,
        [tokenHash, now]
      )
      const row = result.rows[0]

      return row ? toAuthUser(row) : null
    },

    async deleteSession(tokenHash) {
      await database.query('delete from sessions where session_token_hash = $1', [tokenHash])
    },
  }
}
