-- =============================================================================
-- Migration 0002: Adiciona coluna `color` em `public.categories`
-- =============================================================================
-- Corrige a divergencia entre `supabase/schema.sql` e o banco remoto
-- `finances-app`, onde a tabela `categories` ainda nao possui `color`.
-- Idempotente e portavel para qualquer PostgreSQL.
-- =============================================================================

alter table public.categories
  add column if not exists color text;
