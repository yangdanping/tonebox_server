import { describe, expect, it } from 'vitest'

import { ApiResponse } from './api-response.js'

describe('ApiResponse', () => {
  it('wraps successful data', () => {
    expect(ApiResponse.success({ id: '1' })).toEqual({
      data: {
        id: '1',
      },
    })
  })

  it('wraps errors with empty details by default', () => {
    expect(ApiResponse.error('NOT_FOUND', 'Not found')).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Not found',
        details: {},
      },
    })
  })

  it('preserves structured error details', () => {
    expect(ApiResponse.error('INVALID_QUERY', 'Invalid query', { field: 'q' })).toEqual({
      error: {
        code: 'INVALID_QUERY',
        message: 'Invalid query',
        details: {
          field: 'q',
        },
      },
    })
  })
})
