// Both the read-only estimate and the locked allocation query bind model, start and end in that order.
export const availableUnits = `
  from pedal_units pu
  where pu.pedal_id = $1
    and pu.status = 'available'
    and not exists (
      select 1
      from order_item_allocations a
      join order_items oi on oi.id = a.order_item_id
      join orders o on o.id = oi.order_id
      where a.pedal_unit_id = pu.id
        and o.status in ('confirmed', 'packing', 'shipped', 'delivered')
        and o.rental_start_date <= $3::date
        and o.rental_end_date >= $2::date
    )`
