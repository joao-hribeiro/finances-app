-- =============================================================================
-- Migration 0003: Adiciona coluna `institution` (banco/instituicao) em
-- `public.transactions`
-- =============================================================================
-- Identifica de qual banco/instituicao a transacao veio (ex.: 'Nubank',
-- 'Banco Inter', 'Itau', etc.). Nullable para manter compatibilidade com
-- lancamentos manuais e registros antigos.
-- Portavel para qualquer PostgreSQL.
-- =============================================================================

alter table public.transactions
  add column if not exists institution text;

create index if not exists idx_transactions_institution
  on public.transactions (institution)
  where institution is not null;
