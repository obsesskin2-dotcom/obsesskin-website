-- =====================================================================
-- OBSESSKIN — Supabase database setup
-- Run this whole file once in: Supabase → SQL Editor → New query → Run
-- It is safe to run again (it will not delete existing data).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Admins (who may open the Admin Dashboard) ----------
create table if not exists public.admin_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------- Website content managed from the Admin Dashboard ----------
-- (settings, products list, pages, media library, SEO, menu …)
create table if not exists public.admin_content (
  section    text primary key,
  content    jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------- Products (used by checkout to verify prices) ----------
create table if not exists public.products (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null unique,
  description             text,
  category                text,
  category_id             uuid,
  price                   numeric(12,2),
  image_url               text,
  is_active               boolean not null default true,
  estimated_delivery_date date,
  created_at              timestamptz not null default now()
);

-- ---------- Orders ----------
create table if not exists public.orders (
  id                      uuid primary key default gen_random_uuid(),
  tracking_id             text unique,
  customer_name           text not null,
  email                   text,
  phone                   text not null,
  address                 text not null,
  subtotal                numeric(12,2) not null default 0,
  delivery_fee            numeric(12,2) not null default 0,
  total                   numeric(12,2) not null default 0,
  payment_method          text,
  payment_status          text,
  transaction_reference   text,
  delivery_fee_wallet     text,
  order_status            text not null default 'Received',
  estimated_delivery_days integer default 5,
  expected_delivery_date  text,
  expected_delivery_time  text,
  dispatch_date           text,
  current_location        text,
  tracking_note           text,
  delivery_status         text default 'Not Delivered',
  tracking_history        jsonb not null default '[]'::jsonb,
  payment_verified_at     text,
  status_updated_at       text,
  created_at              timestamptz not null default now()
);

-- (If an older orders table already exists, add any missing columns.)
alter table public.orders add column if not exists tracking_id text;
alter table public.orders add column if not exists delivery_fee_wallet text;
alter table public.orders add column if not exists estimated_delivery_days integer default 5;
alter table public.orders add column if not exists expected_delivery_date text;
alter table public.orders add column if not exists expected_delivery_time text;
alter table public.orders add column if not exists dispatch_date text;
alter table public.orders add column if not exists current_location text;
alter table public.orders add column if not exists tracking_note text;
alter table public.orders add column if not exists delivery_status text default 'Not Delivered';
alter table public.orders add column if not exists tracking_history jsonb not null default '[]'::jsonb;
alter table public.orders add column if not exists payment_verified_at text;
alter table public.orders add column if not exists status_updated_at text;
alter table public.products add column if not exists category text;

create table if not exists public.order_items (
  id                      uuid primary key default gen_random_uuid(),
  order_id                uuid not null references public.orders(id) on delete cascade,
  product_id              uuid references public.products(id) on delete set null,
  product_name_snapshot   text,
  quantity                integer not null default 1 check (quantity between 1 and 99),
  price                   numeric(12,2) not null default 0,
  estimated_delivery_date date
);
create index if not exists order_items_order_id_idx on public.order_items(order_id);

-- ---------- Customer reviews (shown after admin approval) ----------
create table if not exists public.reviews (
  id            uuid primary key default gen_random_uuid(),
  customer_name text not null,
  review_text   text not null,
  rating        integer not null check (rating between 1 and 5),
  product_name  text,
  is_approved   boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists reviews_product_idx on public.reviews(product_name, is_approved);

-- =====================================================================
-- Security (Row Level Security)
-- The website's Netlify functions use the secret key on the server.
-- Browsers may only: read active products, and check their own admin row.
-- =====================================================================
alter table public.admin_users   enable row level security;
alter table public.admin_content enable row level security;
alter table public.products      enable row level security;
alter table public.orders        enable row level security;
alter table public.order_items   enable row level security;
alter table public.reviews       enable row level security;

drop policy if exists "admin can read own admin row" on public.admin_users;
create policy "admin can read own admin row" on public.admin_users
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "public can read active products" on public.products;
create policy "public can read active products" on public.products
  for select to anon, authenticated using (is_active = true);

grant usage on schema public to anon, authenticated, service_role;
grant select on public.products to anon, authenticated;
grant select on public.admin_users to authenticated;
grant all on all tables in schema public to service_role;

-- =====================================================================
-- Image / video storage (Media Library, product photos, page galleries)
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', true, 52428800)
on conflict (id) do update set public = true;

drop policy if exists "admins upload media" on storage.objects;
create policy "admins upload media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

drop policy if exists "admins update media" on storage.objects;
create policy "admins update media" on storage.objects
  for update to authenticated
  using (bucket_id = 'media' and exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

drop policy if exists "admins delete media" on storage.objects;
create policy "admins delete media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

-- =====================================================================
-- Starting products (same as the website). Edit later from the Admin Dashboard.
-- =====================================================================
insert into public.products (name, category, price, description, is_active) values
  ('Sun Aura Sunscreen SPF 60+', 'Sun Care',    1049, 'Daily sun-care essential. 30 ml.', true),
  ('Glowvia Serum',              'Serum',       1499, 'A lightweight serum for your skincare ritual. 30 ml.', true),
  ('Glowvia Whitening Cream',    'Moisturizer', 1399, 'Cream texture for your daily routine. 30 ml.', true),
  ('Glowvia Face Wash',          'Face Wash',   1049, 'Gentle daily cleansing step. 60 ml.', true),
  ('Hairnova Shampoo',           'Hair Care',   1049, 'Everyday hair-care essential. 100 ml.', true),
  ('Hairnova Conditioner',       'Hair Care',   null, 'A conditioner listing for your hair-care range. Product details to be confirmed.', false),
  ('Hairnova Hair Serum',        'Hair Care',   null, 'A hair-serum listing for your hair-care range. Product details to be confirmed.', false),
  ('Hairnova Hair Mask',         'Hair Care',   null, 'A hair-mask listing for your hair-care range. Product details to be confirmed.', false),
  ('Acnova Face Serum',          'Serum',       1499, 'A lightweight face serum. 30 ml.', true),
  ('Acnova Face Wash',           'Face Wash',   1049, 'Daily face wash. 60 ml.', true),
  ('Nourish Moisturizer',        'Moisturizer', 1390, 'A soft, comforting skincare step. 50 ml.', true)
on conflict (name) do nothing;

-- =====================================================================
-- LAST STEP — make your login an admin:
-- 1) Supabase → Authentication → Users → "Add user" → create your admin
--    email + password (tick "Auto Confirm User").
-- 2) Put that email below and run ONLY these two lines:
--
-- insert into public.admin_users (user_id)
-- select id from auth.users where email = 'YOUR-ADMIN-EMAIL@gmail.com'
-- on conflict do nothing;
-- =====================================================================
