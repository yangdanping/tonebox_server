create table users (
  id bigint generated always as identity primary key,
  username text not null check (length(username) between 2 and 40),
  password_hash text not null,
  role text not null check (role in ('admin', 'customer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index users_username_lower_unique on users (lower(username));

create table user_profiles (
  user_id bigint primary key references users(id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 80),
  phone text,
  address_line text,
  city text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table pedal_types (
  id bigint generated always as identity primary key,
  slug text not null unique check (length(slug) between 2 and 60),
  name text not null check (length(name) between 2 and 80),
  sort_order bigint not null default 0
);

create table tone_tags (
  id bigint generated always as identity primary key,
  slug text not null unique check (length(slug) between 2 and 60),
  name text not null check (length(name) between 2 and 80),
  color text
);

create table pedals (
  id bigint generated always as identity primary key,
  type_id bigint not null references pedal_types(id),
  brand text not null check (length(brand) between 1 and 120),
  model text not null check (length(model) between 1 and 120),
  slug text not null unique check (length(slug) between 2 and 120),
  description text not null default '',
  daily_rate numeric(10, 2) not null check (daily_rate >= 0),
  deposit_amount numeric(10, 2) not null check (deposit_amount >= 0),
  stock_count bigint not null check (stock_count >= 0),
  image_url text,
  image_alt text,
  asset_source text not null default 'generated' check (asset_source in ('generated', 'photo', 'illustration')),
  audio_preset jsonb not null default '{}' check (jsonb_typeof(audio_preset) = 'object'),
  visual_config jsonb not null default '{}' check (jsonb_typeof(visual_config) = 'object'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index pedals_type_id_idx on pedals(type_id);
create index pedals_active_catalog_idx on pedals(type_id, brand, model) where is_active = true;
create index pedals_catalog_search_idx on pedals (lower(brand || ' ' || model));

create table pedal_tone_tags (
  pedal_id bigint not null references pedals(id) on delete cascade,
  tone_tag_id bigint not null references tone_tags(id) on delete cascade,
  primary key (pedal_id, tone_tag_id)
);

create index pedal_tone_tags_tone_tag_id_idx on pedal_tone_tags(tone_tag_id);

create table sessions (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id) on delete cascade,
  session_token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index sessions_user_id_idx on sessions(user_id);
create index sessions_expires_at_idx on sessions(expires_at);

create table orders (
  id bigint generated always as identity primary key,
  user_id bigint not null references users(id),
  status text not null check (status in ('pending', 'confirmed', 'packing', 'shipped', 'delivered', 'returned', 'cancelled')),
  rental_start_date date not null,
  rental_end_date date not null,
  rental_days bigint not null check (rental_days > 0),
  subtotal_amount numeric(10, 2) not null check (subtotal_amount >= 0),
  deposit_amount numeric(10, 2) not null check (deposit_amount >= 0),
  total_due_amount numeric(10, 2) not null check (total_due_amount >= 0),
  shipping_name text not null,
  shipping_phone text not null,
  shipping_address text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (rental_end_date >= rental_start_date)
);

create index orders_user_id_idx on orders(user_id);
create index orders_status_idx on orders(status);
create index orders_created_at_idx on orders(created_at);

create table order_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references orders(id) on delete cascade,
  pedal_id bigint not null references pedals(id),
  pedal_brand_snapshot text not null,
  pedal_model_snapshot text not null,
  daily_rate_snapshot numeric(10, 2) not null check (daily_rate_snapshot >= 0),
  deposit_snapshot numeric(10, 2) not null check (deposit_snapshot >= 0),
  quantity bigint not null check (quantity > 0),
  line_subtotal_amount numeric(10, 2) not null check (line_subtotal_amount >= 0),
  line_deposit_amount numeric(10, 2) not null check (line_deposit_amount >= 0)
);

create index order_items_order_id_idx on order_items(order_id);
create index order_items_pedal_id_idx on order_items(pedal_id);

create table order_events (
  id bigint generated always as identity primary key,
  order_id bigint not null references orders(id) on delete cascade,
  event_type text not null,
  title text not null,
  description text not null default '',
  created_by_user_id bigint references users(id),
  created_at timestamptz not null default now()
);

create index order_events_order_id_created_at_idx on order_events(order_id, created_at);
create index order_events_created_by_user_id_idx on order_events(created_by_user_id);

create table logistics_points (
  id bigint generated always as identity primary key,
  order_id bigint not null references orders(id) on delete cascade,
  label text not null,
  latitude double precision not null,
  longitude double precision not null,
  point_kind text not null check (point_kind in ('origin', 'current', 'destination', 'checkpoint')),
  sequence bigint not null,
  recorded_at timestamptz not null default now()
);

create index logistics_points_order_id_sequence_idx on logistics_points(order_id, sequence);

create function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger users_set_updated_at
before update on users
for each row execute function set_updated_at();

create trigger user_profiles_set_updated_at
before update on user_profiles
for each row execute function set_updated_at();

create trigger pedals_set_updated_at
before update on pedals
for each row execute function set_updated_at();

create trigger orders_set_updated_at
before update on orders
for each row execute function set_updated_at();
