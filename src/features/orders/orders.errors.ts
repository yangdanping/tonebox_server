export type OrderErrorCode =
  | 'INVALID_ORDER'
  | 'PEDAL_UNAVAILABLE'
  | 'INVALID_ORDER_TRANSITION'
  | 'INSUFFICIENT_AVAILABILITY'

export class OrderDomainError extends Error {
  readonly code: OrderErrorCode

  constructor(code: OrderErrorCode, message: string) {
    super(message)
    this.name = 'OrderDomainError'
    this.code = code
  }
}
