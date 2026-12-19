# Financeiro — Controle Financeiro Pessoal

Aplicativo minimalista de controle financeiro pessoal feito com **React Native + Expo (TypeScript e Expo Router)**, compatível com **iOS, Android (via Expo Go)** e **Web (navegador)**. Funciona **100% localmente** (sem conta e sem Supabase) **ou** sincronizado na nuvem com **Supabase**.

## Recursos principais

- **Resumo (Dashboard):** saldo mensal, receitas, gastos totais, rosca de consumo por categoria, barra proporcional Fixos vs. Eventuais/Parcelados e gráfico de evolução dos últimos 6 meses.
- **Lançamento ultra-rápido (`+`):** foco automático no valor com máscara em R$, nome, categoria em chips de 1 clique e data preenchida com hoje.
- **Compras parceladas (cartão):** divide valor total (ajustando centavos na 1ª parcela) ou multiplica valor da parcela entre 2x e 24x, exibindo `Nome (2/10)` no extrato com edição/exclusão individual ou da série completa.
- **Gastos fixos:** lista mensal com checkbox otimista de Pago/Pendente, resumo de Total/Pago/Pendente e ajuste de valor apenas para o mês selecionado (ex.: conta de luz).
- **Receitas:** lançamento de entradas com opção de repetir/duplicar receitas do mês anterior.
- **Extrato:** busca por nome/categoria/observação e filtros rápidos (Todos, Eventuais, Parcelados, Receitas e Categoria).
- **Ajustes:** gestão de categorias (criar, renomear, trocar ícone e arquivar), exportação em **CSV** e **JSON** e ferramentas de modo local (dados de exemplo e limpeza).
- **Sem tela de login:** abre direto no painel principal.

---

## Como rodar (3 opções)

### Opção 1 — Hospedagem 100% local (Recomendada para usar sem Supabase)

Gera a versão web em `dist/` e sobe um servidor Node.js local em [`server/local-server.mjs`](./server/local-server.mjs) que:
- Serve o aplicativo em `http://localhost:3333` (e no IP da sua rede Wi-Fi para abrir pelo celular).
- Salva **todos os dados** em arquivo local `data/financeiro.json` (ignorado pelo Git).
- Sincroniza abas abertas em tempo real via Server-Sent Events (SSE).

```bash
npm run serve:local
```

Se a pasta `dist/` já estiver gerada, basta rodar `npm run local:server`.

> Dica: na primeira abertura sem dados, clique em **Carregar dados de exemplo** (na tela Resumo ou em Ajustes) para explorar todos os gráficos, extrato e gastos fixos preenchidos.

### Opção 2 — Modo local rápido de desenvolvimento (dispositivo/navegador)

Sem configurar `.env` nem servidor, o app salva os dados automaticamente no próprio navegador ou celular via `AsyncStorage`:

```bash
# Computador (navegador)
npm run web

# Celular (Expo Go)
npx expo start
```

> Para apontar o Expo Go no celular para o servidor local do computador (mantendo tudo no `data/financeiro.json`), defina `EXPO_PUBLIC_LOCAL_API_URL=http://<IP-DO-SEU-PC>:3333` no `.env` e reinicie com `npx expo start -c`.

### Opção 3 — Nuvem com Supabase (sincronização pela internet)

1. Crie um projeto gratuito em [https://supabase.com](https://supabase.com).
2. No menu lateral, abra **SQL Editor** → **New query**, cole [`supabase/schema.sql`](./supabase/schema.sql) e clique em **Run**.
3. Copie `.env.example` para `.env`:
   - **Windows (PowerShell):** `Copy-Item .env.example .env`
   - **macOS/Linux:** `cp .env.example .env`
4. Preencha com as credenciais de **Project Settings** → **API**:

```env
EXPO_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=sua-chave-anon-ou-publishable-aqui
```

5. Reinicie o Expo com cache limpo: `npx expo start -c`.

> Quando `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY` estão preenchidos (e `EXPO_PUBLIC_STORAGE_MODE` não é `local`), o app usa automaticamente o Supabase.

---

## Sincronização automática com Nubank e outros bancos (Meu Pluggy)

Funciona **direto no app Android (APK)** (sem precisar do PC ligado) **e** também no **servidor local** (`npm run serve:local`). O **Meu Pluggy** usa Open Finance oficial e gratuito para uso pessoal (até 5 conexões do mesmo titular), evitando duplicidades via `external_id` e filtrando pagamentos de fatura e movimentações internas de Caixinha/RDB.

### Passo a passo (configuração única)
1. Acesse [https://meu.pluggy.ai](https://meu.pluggy.ai), crie sua conta e conecte o **Nubank** (ou outro banco compatível com Open Finance).
2. Acesse [https://dashboard.pluggy.ai](https://dashboard.pluggy.ai) com o mesmo e-mail (pode ignorar avisos de trial de 15 dias para uso pessoal), crie uma **Application**, vincule o conector **MeuPluggy** em *Demo → Connect Account* e copie:
   - `PLUGGY_CLIENT_ID`
   - `PLUGGY_CLIENT_SECRET`
   - `PLUGGY_ITEM_ID`
3. Abra **Ajustes → Bancos (Meu Pluggy)** no app (o formulário já abre expandido enquanto não estiver configurado), cole os 3 dados e toque em **Salvar e testar conexão**. No servidor local, você também pode colocá-los no `.env` seguindo [`.env.example`](./.env.example).

> **Segurança e código aberto (GitHub):** Você pode publicar este repositório como código aberto sem problemas — cada pessoa que clonar o projeto usa as próprias credenciais gratuitas do Meu Pluggy localmente (não hospede um serviço compartilhado para terceiros usando suas chaves). Os arquivos `.env` e `data/` já estão no `.gitignore`.

### Classificação automática em 4 camadas
1. **Regras suas + aprendizado automático:** regras locais e seu histórico. Ao editar a categoria de um lançamento no Extrato (no servidor local ou no celular), o sistema aprende a regra automaticamente.
2. **Dicionário brasileiro + receitas por nome:** reconhece estabelecimentos comuns (`iFood`, `Uber`, `99`, `Spotify`, farmácias, mercados, etc.) e cruza Pix recebidos com o nome das suas categorias de receita.
3. **Categoria nativa da Pluggy:** traduz a categoria enriquecida pela própria Pluggy para as categorias do app.
4. **Fallback opcional com IA gratuita (Gemini):** se você informar `GEMINI_API_KEY` (Google AI Studio), apenas lançamentos genéricos não resolvidos nas 3 camadas anteriores são consultados; sem chave, entram em **Outros** com marcação `Revisar categoria`.

---

## Build automático de APK Android (GitHub Actions)

O workflow [`.github/workflows/build-android-apk.yml`](./.github/workflows/build-android-apk.yml) roda automaticamente em todo `push` na branch `main` (ou manualmente na aba **Actions**) e gera um **APK standalone (`assembleRelease`)** pronto para instalar no Android — sem precisar de conta paga ou secrets obrigatórios.

- **Onde baixar o APK no celular:** abra o repositório no GitHub → **Releases** → **latest** e baixe `financeiro-latest.apk` (também disponível em **Actions → build → Artifacts** por 30 dias).
- **Secrets opcionais no GitHub** (*Settings → Secrets and variables → Actions*):
  - `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_LOCAL_API_URL` (se quiser embutir sincronização com Supabase ou servidor local no APK).
  - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (se quiser assinar com um keystore próprio; sem eles, o build usa a assinatura padrão de desenvolvimento para instalação direta).

---

## Scripts disponíveis

```bash
npm run serve:local   # Gera dist/ e hospeda localmente em http://localhost:3333
npm run local:server  # Apenas inicia o servidor local (porta 3333)
npm run sync:nubank   # Executa uma sincronização avulsa com o Meu Pluggy via terminal
npm run build:web     # Exporta o bundle web para dist/
npm run web           # Abre o servidor de desenvolvimento Expo Web
npm start             # Inicia o Expo para iOS/Android via Expo Go
npm run typecheck     # Valida tipos TypeScript (tsc --noEmit)
```

## Nota de segurança

Por ser um aplicativo de uso pessoal direto sem tela de login, o `supabase/schema.sql` habilita RLS com políticas permissivas (`using (true) with check (true)`). **Não exponha um servidor local ou projeto Supabase com dados sensíveis na internet pública.** Se quiser multiusuário no futuro, ative o Supabase Auth, adicione `user_id uuid references auth.users(id)` às tabelas e restrinja as políticas com `(select auth.uid()) = user_id`.
