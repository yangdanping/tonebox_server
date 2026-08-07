import { OrderDomainError } from './orders.errors.js'
import type {
  AdminOrderTransition,
  OrderStatus,
} from './orders.types.js'

export type OrderTransition = {
  eventType: string
  eventTitle: string
}

const transitions: Record<
  OrderStatus,
  Partial<Record<AdminOrderTransition, OrderTransition>>
> = {
  pending: {
    confirmed: {
      eventType: 'order_confirmed',
      eventTitle: 'Rental request confirmed',
    },
    cancelled: {
      eventType: 'order_cancelled',
      eventTitle: 'Rental request cancelled',
    },
  },
  confirmed: {
    packing: {
      eventType: 'order_packing',
      eventTitle: 'Order is being packed',
    },
  },
  packing: {
    shipped: {
      eventType: 'order_shipped',
      eventTitle: 'Order shipped',
    },
  },
  shipped: {
    delivered: {
      eventType: 'order_delivered',
      eventTitle: 'Order delivered',
    },
  },
  delivered: {
    returned: {
      eventType: 'order_returned',
      eventTitle: 'Order returned',
    },
  },
  returned: {},
  cancelled: {},
}

export function getOrderTransition(
  current: OrderStatus,
  target: AdminOrderTransition
) {
  const transition = transitions[current][target]

  if (!transition) {
    throw new OrderDomainError(
      'INVALID_ORDER_TRANSITION',
      `Cannot transition order from ${current} to ${target}`
    )
  }

  return transition
}
