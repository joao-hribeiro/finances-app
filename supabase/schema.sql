-- =============================================================================
-- Controle Financeiro Pessoal — Schema Supabase (Postgres)
-- =============================================================================
-- Como usar:
-- 1. No painel do Supabase, abra "SQL Editor" -> "New query".
-- 2. Cole todo este arquivo e clique em "Run".
-- 3. Este script é idempotente: pode ser executado novamente sem erros ou
--    duplicação de categorias iniciais.
--
-- NOTA DE SEGURANÇA (Uso Pessoal Sem Login):
-- As políticas abaixo permitem acesso completo às roles `anon` e `authenticated`
-- porque o app foi projetado para uso pessoal direto, sem tela de autenticação.
-- Se no futuro você adicionar login (Supabase Auth), adicione uma coluna
-- `user_id uuid references auth.users(id)` nas tabelas e substitua as políticas
-- por: `using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)`.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Tabelas
-- -----------------------------------------------------------------------------

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null check (type in ('expense', 'income')),
  icon text not null default 'tag',
  color text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  constraint categories_name_type_unique unique (name, type)
);

-- Migração idempotente para bases existentes
alter table public.categories
  add column if not exists color text;

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  amount numeric(12, 2) not null check (amount > 0),
  type text not null check (type in ('expense', 'income')),
  category_id uuid not null references public.categories(id) on delete restrict,
  date date not null,
  is_installment boolean not null default false,
  installment_group_id uuid,
  installment_number int check (installment_number is null or installment_number >= 1),
  installment_total int check (installment_total is null or installment_total >= 2),
  notes text,
  external_id text,
  source text not null default 'manual' check (source in ('manual', 'pluggy')),
  classification_source text check (
    classification_source is null
    or classification_source in ('rule', 'history', 'pluggy', 'ai', 'fallback')
  ),
  created_at timestamptz not null default now(),
  constraint transactions_installment_consistency check (
    (
      is_installment = false
      and installment_group_id is null
      and installment_number is null
      and installment_total is null
    )
    or (
      is_installment = true
      and installment_group_id is not null
      and installment_number is not null
      and installment_total is not null
      and installment_number <= installment_total
    )
  )
);

-- Migração idempotente para bases existentes
alter table public.transactions
  add column if not exists external_id text;

alter table public.transactions
  add column if not exists source text not null default 'manual';

alter table public.transactions
  add column if not exists classification_source text;

create table if not exists public.fixed_expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  default_amount numeric(12, 2) not null check (default_amount > 0),
  category_id uuid not null references public.categories(id) on delete restrict,
  due_day int not null check (due_day between 1 and 31),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.fixed_expense_payments (
  id uuid primary key default gen_random_uuid(),
  fixed_expense_id uuid not null references public.fixed_expenses(id) on delete cascade,
  month_key text not null check (month_key ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount numeric(12, 2) not null check (amount >= 0),
  is_paid boolean not null default false,
  paid_at timestamptz,
  constraint fixed_expense_payments_unique_month unique (fixed_expense_id, month_key)
);

create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (
    category in ('fixed_income', 'stocks', 'real_estate', 'funds', 'crypto', 'pension', 'other')
  ),
  institution text,
  current_balance numeric(12, 2) not null default 0 check (current_balance >= 0),
  notes text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.investment_movements (
  id uuid primary key default gen_random_uuid(),
  investment_id uuid not null references public.investments(id) on delete cascade,
  type text not null check (type in ('contribution', 'redemption')),
  amount numeric(12, 2) not null check (amount > 0),
  date date not null,
  notes text,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. Índices (Foreign Keys e consultas frequentes)
-- -----------------------------------------------------------------------------

create index if not exists idx_transactions_category_id
  on public.transactions (category_id);

create index if not exists idx_transactions_date_type
  on public.transactions (date desc, type);

create index if not exists idx_transactions_installment_group_id
  on public.transactions (installment_group_id)
  where installment_group_id is not null;

create unique index if not exists idx_transactions_external_id_unique
  on public.transactions (external_id)
  where external_id is not null;

create index if not exists idx_fixed_expenses_category_id
  on public.fixed_expenses (category_id);

create index if not exists idx_fixed_expenses_active_due
  on public.fixed_expenses (is_active, due_day);

create index if not exists idx_fixed_expense_payments_month_key
  on public.fixed_expense_payments (month_key);

create index if not exists idx_investments_archived_name
  on public.investments (is_archived, name);

create index if not exists idx_investment_movements_investment_id
  on public.investment_movements (investment_id);

create index if not exists idx_investment_movements_date
  on public.investment_movements (date desc);

-- -----------------------------------------------------------------------------
-- 3. Permissões da Data API e RLS permissivo (uso pessoal sem login)
-- -----------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on
  public.categories,
  public.transactions,
  public.fixed_expenses,
  public.fixed_expense_payments,
  public.investments,
  public.investment_movements
to anon, authenticated;

alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.fixed_expenses enable row level security;
alter table public.fixed_expense_payments enable row level security;
alter table public.investments enable row level security;
alter table public.investment_movements enable row level security;

drop policy if exists "personal_app_full_access_categories" on public.categories;
create policy "personal_app_full_access_categories"
  on public.categories
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "personal_app_full_access_transactions" on public.transactions;
create policy "personal_app_full_access_transactions"
  on public.transactions
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "personal_app_full_access_fixed_expenses" on public.fixed_expenses;
create policy "personal_app_full_access_fixed_expenses"
  on public.fixed_expenses
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "personal_app_full_access_fixed_expense_payments" on public.fixed_expense_payments;
create policy "personal_app_full_access_fixed_expense_payments"
  on public.fixed_expense_payments
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "personal_app_full_access_investments" on public.investments;
create policy "personal_app_full_access_investments"
  on public.investments
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "personal_app_full_access_investment_movements" on public.investment_movements;
create policy "personal_app_full_access_investment_movements"
  on public.investment_movements
  for all
  to anon, authenticated
  using (true)
  with check (true);

-- -----------------------------------------------------------------------------
-- 4. Realtime (sincronização em tempo real entre celular e computador)
-- -----------------------------------------------------------------------------

do $$
declare
  tbl text;
  tables text[] := array[
    'categories',
    'transactions',
    'fixed_expenses',
    'fixed_expense_payments',
    'investments',
    'investment_movements'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array tables loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Seed inicial de categorias (idempotente)
-- -----------------------------------------------------------------------------

insert into public.categories (name, type, icon, color) values
  -- Despesas
  ('Alimentação', 'expense', 'utensils', '#EA580C'),
  ('Moradia', 'expense', 'home', '#2563EB'),
  ('Transporte', 'expense', 'car', '#0D9488'),
  ('Saúde', 'expense', 'heart-pulse', '#E11D48'),
  ('Lazer', 'expense', 'gamepad-2', '#7C3AED'),
  ('Assinaturas', 'expense', 'repeat', '#4F46E5'),
  ('Educação', 'expense', 'graduation-cap', '#0284C7'),
  ('Outros', 'expense', 'circle-dot', '#64748B'),
  -- Receitas
  ('Salário', 'income', 'wallet', '#16A34A'),
  ('Freelance', 'income', 'laptop', '#059669'),
  ('Rendimentos', 'income', 'trending-up', '#0D9488'),
  ('Outros', 'income', 'circle-dot', '#64748B')
on conflict (name, type) do nothing;
