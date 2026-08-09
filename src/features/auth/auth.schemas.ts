import { z } from 'zod'

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(40),
  password: z.string().min(1).max(200),
})

export const devLoginSchema = z.object({
  role: z.enum(['customer', 'admin']),
})
