export type AuthRole = 'admin' | 'customer'

export type AuthUser = {
  id: string
  username: string
  role: AuthRole
  displayName: string
}

export type LoginUser = AuthUser & {
  passwordHash: string
}

export type AuthEnv = {
  Variables: {
    authUser: AuthUser
  }
}
