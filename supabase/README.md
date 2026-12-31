# Migrations do Banco (Supabase + Portável para PostgreSQL)

As migrations em `supabase/migrations/` seguem o padrão do Supabase CLI, mas usam **SQL PostgreSQL puro**. Blocos exclusivos do Supabase (`anon`/`authenticated`, políticas de Data API e `supabase_realtime`) ficam dentro de blocos `do $$` com verificação de existência, então os mesmos arquivos `.sql` rodam sem erro em qualquer outro provedor Postgres (Neon, Railway, RDS, Render, Postgres local).

## Estrutura

- `supabase/config.toml` — configuração mínima do Supabase CLI.
- `supabase/migrations/` — histórico versionado de schema (fonte da verdade).
  - `20261219000000_initial_schema.sql` — baseline atual do banco (`categories`, `transactions`, `fixed_expenses`, `fixed_expense_payments`).
  - `20261231000000_add_category_color.sql` — adiciona a coluna `categories.color`.
- `supabase/seed.sql` — categorias iniciais (idempotente, separado das migrations).
- `supabase/schema.sql` — mantido como snapshot legado para quem quiser colar manualmente no SQL Editor.

## Configuração inicial no projeto Supabase existente (`finances-app`)

Como o banco remoto já tem as tabelas base criadas manualmente (sem histórico de migrations), faça o *baseline* uma única vez:

```powershell
# 1. Login e vínculo com o projeto remoto
npx supabase login
npx supabase link --project-ref fsgyemdeiddbovdlwibj

# 2. Marca a migration inicial como já aplicada no projeto remoto (não recria nada)
npx supabase migration repair --status applied 20261219000000 --remote

# 3. Confere o status remoto (deve mostrar apenas 20261231000000 como pendente)
npm run db:status -- --remote

# 4. Aplica a migration pendente no projeto remoto (adiciona categories.color)
npm run db:push -- --remote
```

> Use `--dry-run` se quiser inspecionar antes: `npx supabase db push --remote --dry-run`.

## Fluxo no dia a dia

```powershell
# Criar uma nova migration
npm run db:new add_accounts_and_ml_fields

# Ver migrations locais x remotas
npm run db:status

# Aplicar migrations pendentes
npm run db:push
```

### Regras para manter portabilidade entre nuvens

1. Prefira SQL PostgreSQL padrão (`uuid`, `text`, `numeric(12,2)`, `timestamptz`, `jsonb`, `check`, `index`, `view`).
2. Sempre proteja comandos exclusivos do Supabase (`grant ... to anon/authenticated`, `supabase_realtime`, `auth.*`) com `if exists (...)` ou isole em um arquivo separado.
3. Em views novas, prefira `with (security_invoker = true)` (Postgres 15+).
4. Nunca altere uma migration já aplicada em produção — crie sempre uma nova.

## Como rodar em outra nuvem Postgres no futuro (Neon, RDS, Railway, etc.)

Basta aplicar os arquivos em ordem alfabética usando `psql` (ou qualquer runner como Flyway, Atlas, Sqitch ou Prisma Migrate apontando para os SQLs):

```powershell
Get-ChildItem supabase/migrations/*.sql | Sort-Object Name | ForEach-Object {
  psql $env:DATABASE_URL -v ON_ERROR_STOP=1 -f $_.FullName
}
psql $env:DATABASE_URL -v ON_ERROR_STOP=1 -f supabase/seed.sql
```

Para usar outra nuvem no app sem depender de `supabase-js`, o caminho natural depois é expor uma API REST/RPC própria (ou manter PostgREST/Neon Data API) mantendo a mesma interface de `src/services/financeService.ts`.
