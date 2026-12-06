alter table public.loans
  add column if not exists slip_photos jsonb not null default '[]'::jsonb,
  add column if not exists closed_date date,
  add column if not exists closed_at timestamptz;

alter table public.payments
  add column if not exists slip_photos jsonb not null default '[]'::jsonb,
  add column if not exists created_at timestamptz not null default now();
