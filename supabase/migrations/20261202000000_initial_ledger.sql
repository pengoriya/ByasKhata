create table public.loans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  borrower_name text not null check (char_length(btrim(borrower_name)) between 1 and 80),
  phone text not null default '' check (char_length(phone) <= 30),
  principal numeric(14, 2) not null check (principal > 0),
  annual_rate numeric(7, 2) not null check (annual_rate between 0 and 1000),
  compounding text not null check (compounding in ('monthly', 'yearly')),
  start_date date not null,
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.collateral_items (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_type text not null check (char_length(btrim(item_type)) between 1 and 80),
  gross_weight numeric(12, 3) not null check (gross_weight > 0),
  net_weight numeric(12, 3) not null check (net_weight > 0 and net_weight <= gross_weight),
  purity text not null check (char_length(btrim(purity)) between 1 and 40),
  assessed_value numeric(14, 2) not null check (assessed_value > 0),
  valuation_date date not null,
  created_at timestamptz not null default now(),
  foreign key (loan_id, owner_id) references public.loans (id, owner_id) on delete cascade
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  amount numeric(14, 2) not null check (amount > 0),
  payment_date date not null,
  created_at timestamptz not null default now(),
  foreign key (loan_id, owner_id) references public.loans (id, owner_id) on delete cascade
);

create index loans_owner_created_idx on public.loans (owner_id, created_at desc);
create index collateral_items_loan_idx on public.collateral_items (loan_id);
create index payments_loan_date_idx on public.payments (loan_id, payment_date);

alter table public.loans enable row level security;
alter table public.collateral_items enable row level security;
alter table public.payments enable row level security;

create policy "Owners manage their loans"
  on public.loans for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Owners manage their collateral"
  on public.collateral_items for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.loans
      where loans.id = collateral_items.loan_id and loans.owner_id = (select auth.uid())
    )
  );

create policy "Owners manage their payments"
  on public.payments for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.loans
      where loans.id = payments.loan_id and loans.owner_id = (select auth.uid())
    )
  );

grant select, insert, update, delete on public.loans to authenticated;
grant select, insert, update, delete on public.collateral_items to authenticated;
grant select, insert, update, delete on public.payments to authenticated;
