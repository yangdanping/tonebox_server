lock table orders in exclusive mode;

do $$
begin
  if exists (
    select 1
    from orders
    where status in ('confirmed', 'packing', 'shipped', 'delivered')
  ) then
    raise exception 'Cannot migrate active orders without physical unit mapping';
  end if;
end;
$$;

create table pedal_units (
  id bigint generated always as identity primary key,
  pedal_id bigint not null references pedals(id) on delete cascade,
  asset_tag text not null check (
    asset_tag = btrim(asset_tag)
    and length(asset_tag) between 3 and 80
  ),
  serial_number text check (
    serial_number is null
    or (
      serial_number = btrim(serial_number)
      and length(serial_number) between 1 and 120
    )
  ),
  status text not null default 'available' check (
    status in ('available', 'maintenance', 'retired')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index pedal_units_asset_tag_lower_unique
  on pedal_units (lower(asset_tag));

create unique index pedal_units_serial_number_lower_unique
  on pedal_units (lower(serial_number))
  where serial_number is not null;

create index pedal_units_pedal_status_id_idx
  on pedal_units (pedal_id, status, id);

create trigger pedal_units_set_updated_at
before update on pedal_units
for each row execute function set_updated_at();

create table order_item_allocations (
  id bigint generated always as identity primary key,
  order_item_id bigint not null unique references order_items(id) on delete cascade,
  pedal_unit_id bigint not null references pedal_units(id) on delete restrict,
  allocated_by_user_id bigint not null references users(id),
  allocated_at timestamptz not null default now()
);

create index order_item_allocations_pedal_unit_id_idx
  on order_item_allocations (pedal_unit_id);

create index order_item_allocations_allocated_by_user_id_idx
  on order_item_allocations (allocated_by_user_id);

create function require_active_order_unit_allocation()
returns trigger
language plpgsql
as $$
begin
  if new.status in ('confirmed', 'packing', 'shipped', 'delivered')
    and (
      tg_op = 'INSERT'
      or (tg_op = 'UPDATE' and old.status is distinct from new.status)
    )
    and not exists (
      select 1
      from order_items oi
      join order_item_allocations oia on oia.order_item_id = oi.id
      where oi.order_id = new.id
    )
  then
    raise exception using
      errcode = '23514',
      message = 'Active orders require a physical unit allocation';
  end if;

  return new;
end;
$$;

create trigger orders_require_active_unit_allocation
before insert or update of status on orders
for each row execute function require_active_order_unit_allocation();

insert into pedal_units (pedal_id, asset_tag, status)
select
  p.id,
  format(
    'TB-P%s-U%s',
    lpad(p.id::text, greatest(6, length(p.id::text)), '0'),
    lpad(
      unit_number::text,
      greatest(3, length(unit_number::text)),
      '0'
    )
  ),
  'available'
from pedals p
cross join lateral generate_series(1::bigint, p.stock_count) as units(unit_number);

create function sync_legacy_pedal_stock_count()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    update pedals p
    set stock_count = (
      select count(*)
      from pedal_units pu
      where pu.pedal_id = p.id
        and pu.status = 'available'
    )
    where p.id in (
      select distinct pedal_id
      from new_unit_rows
    );
  elsif tg_op = 'DELETE' then
    update pedals p
    set stock_count = (
      select count(*)
      from pedal_units pu
      where pu.pedal_id = p.id
        and pu.status = 'available'
    )
    where p.id in (
      select distinct pedal_id
      from old_unit_rows
    );
  else
    update pedals p
    set stock_count = (
      select count(*)
      from pedal_units pu
      where pu.pedal_id = p.id
        and pu.status = 'available'
    )
    where p.id in (
      select pedal_id from new_unit_rows
      union
      select pedal_id from old_unit_rows
    );
  end if;

  return null;
end;
$$;

create trigger pedal_units_sync_legacy_stock_after_insert
after insert on pedal_units
referencing new table as new_unit_rows
for each statement execute function sync_legacy_pedal_stock_count();

create trigger pedal_units_sync_legacy_stock_after_delete
after delete on pedal_units
referencing old table as old_unit_rows
for each statement execute function sync_legacy_pedal_stock_count();

create trigger pedal_units_sync_legacy_stock_after_update
after update on pedal_units
referencing old table as old_unit_rows new table as new_unit_rows
for each statement execute function sync_legacy_pedal_stock_count();
