export type ApiSuccess<T> = {
  data: T
}

export type ApiError = {
  error: {
    code: string
    message: string
    details: Record<string, unknown>
  }
}

export const ApiResponse = {
  success<T>(data: T): ApiSuccess<T> {
    return { data }
  },

  error(code: string, message: string, details: Record<string, unknown> = {}): ApiError {
    return {
      error: {
        code,
        message,
        details,
      },
    }
  },
}
