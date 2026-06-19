create table if not exists templates (
  id text primary key,
  name text not null,
  description text,
  preview_image text,
  overlay_image text,
  event_title text,
  logo_text text,
  show_date boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists packages (
  id text primary key,
  name text not null,
  quantity integer not null,
  price numeric not null,
  description text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists settings (
  id text primary key,
  payment_provider text,
  idle_timeout_seconds integer,
  download_retention_hours integer,
  kiosk_mode boolean default true,
  payment_config jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists sessions (
  id text primary key,
  template_id text,
  template_name text,
  package_id text,
  package_name text,
  package_price numeric,
  package_quantity integer,
  status text,
  payment_status text,
  photo_count integer,
  captured_photos jsonb default '[]'::jsonb,
  final_strip_url text,
  download_code text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists payments (
  id text primary key,
  session_id text,
  provider text,
  provider_ref text,
  qr_image text,
  checkout_url text,
  status text,
  amount numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
