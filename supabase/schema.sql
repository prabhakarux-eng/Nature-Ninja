-- Nature Ninja order storage
-- Run this in Supabase Dashboard > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_reference text not null unique,
  full_name text not null,
  phone text not null,
  email text,
  address_line1 text not null,
  address_line2 text,
  landmark text,
  city text not null,
  state text not null,
  pincode text not null,
  items jsonb not null,
  subtotal numeric(10,2) not null check (subtotal >= 0),
  gift_wrap boolean not null default false,
  gift_wrap_charge numeric(10,2) not null default 0 check (gift_wrap_charge >= 0),
  total numeric(10,2) not null check (total >= 0),
  status text not null default 'New'
    check (status in ('New','Contacted','Payment Pending','Payment Received','Processing','Dispatched','Delivered','Cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_status_idx on public.orders (status);

-- Browser visitors must NOT read or write the table directly.
-- The Edge Function writes with the server-side service-role key, which bypasses RLS.
alter table public.orders enable row level security;
revoke all on table public.orders from anon;
revoke all on table public.orders from authenticated;
-- No browser role (anon or authenticated) can read or mutate orders.
-- View/manage orders in the Supabase Dashboard for now. If you later build
-- an admin UI, add a SELECT policy restricted to your one admin auth.uid().
