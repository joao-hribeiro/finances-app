-- =============================================================================
-- Seed inicial de categorias (idempotente e portavel para qualquer PostgreSQL)
-- =============================================================================
-- Executado por `supabase db reset` / `supabase db push --include-seed`,
-- ou manualmente em qualquer banco Postgres com `psql -f supabase/seed.sql`.
-- =============================================================================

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
