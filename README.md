# finances-app — Controle Financeiro Pessoal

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

> Para apontar o celular (Expo Go ou APK) ou outro navegador para o servidor local do computador (mantendo tudo no `data/financeiro.json`), abra **Ajustes → Armazenamento e sincronização → Configurar local dos dados**, escolha **Servidor local**, informe `http://<IP-DO-SEU-PC>:3333` e toque em **Salvar e conectar**.

### Opção 3 — Nuvem com Supabase (sincronização pela internet)

1. Crie um projeto gratuito em [https://supabase.com](https://supabase.com).
2. No menu lateral, abra **SQL Editor** → **New query**, cole [`supabase/schema.sql`](./supabase/schema.sql) e clique em **Run**.
3. No painel do Supabase, acesse **Project Settings** → **API** e copie a URL do projeto e a chave `anon`/`publishable`.
4. No aplicativo (web ou mobile), abra **Ajustes → Armazenamento e sincronização → Configurar local dos dados**, escolha **Supabase (nuvem)**, cole os dois campos, teste a conexão e toque em **Salvar e conectar**.

> Nenhuma credencial de armazenamento é injetada durante a compilação da versão web ou mobile. Tudo fica salvo localmente no próprio dispositivo/navegador via `AsyncStorage`.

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

- **Onde baixar o APK no celular:** abra o repositório no GitHub → **Releases** e baixe `finances-app-vX.Y.Z.apk` (ou `finances-app-latest.apk` na release `latest`, também disponível em **Actions → build → Artifacts** por 30 dias).
- **Versionamento automático (SemVer):** a cada geração do APK, o script [`scripts/version-apk.mjs`](./scripts/version-apk.mjs) analisa os commits desde a última tag `v*` usando **Conventional Commits** e sincroniza `package.json`, `package-lock.json`, `app.json` (`expo.version` e `expo.android.versionCode` sempre crescente), cria a tag `vX.Y.Z` e publica a release versionada (com commit `chore(release): vX.Y.Z [skip ci]`):
  - `BREAKING CHANGE:` ou `<tipo>!:` → incrementa **MAJOR** (`X+1.0.0`)
  - `feat:` ou `feat(escopo):` → incrementa **MINOR** (`X.Y+1.0`)
  - `fix:`, `perf:`, `refactor:` ou demais commits → incrementa **PATCH** (`X.Y.Z+1`)
  - Na aba **Actions** (`workflow_dispatch`), você também pode forçar `patch`, `minor`, `major` ou `none`.
- **Secrets opcionais no GitHub** (*Settings → Secrets and variables → Actions*):
  - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (se quiser assinar com um keystore próprio; sem eles, o build usa a assinatura padrão de desenvolvimento para instalação direta).
  - Nenhuma credencial de armazenamento (`Supabase` ou `Servidor local`) é injetada no APK — cada usuário escolhe e configura o local dos dados diretamente em **Ajustes → Armazenamento e sincronização**.

---

## Scripts disponíveis

```bash
npm run serve:local   # Gera dist/ e hospeda localmente em http://localhost:3333
npm run local:server  # Apenas inicia o servidor local (porta 3333)
npm run sync:nubank   # Executa uma sincronização avulsa com o Meu Pluggy via terminal
npm run version:check # Simula o próximo bump SemVer sem alterar arquivos
npm run version:apk   # Aplica o próximo bump SemVer automático (Conventional Commits)
npm run version:patch # Incrementa versão PATCH (0.0.x) em package.json e app.json
npm run version:minor # Incrementa versão MINOR (0.x.0) em package.json e app.json
npm run version:major # Incrementa versão MAJOR (x.0.0) em package.json e app.json
npm run build:web     # Exporta o bundle web para dist/
npm run web           # Abre o servidor de desenvolvimento Expo Web
npm start             # Inicia o Expo para iOS/Android via Expo Go
npm run typecheck     # Valida tipos TypeScript (tsc --noEmit)
```

## Nota de segurança

Por ser um aplicativo de uso pessoal direto sem tela de login, o `supabase/schema.sql` habilita RLS com políticas permissivas (`using (true) with check (true)`). **Não exponha um servidor local ou projeto Supabase com dados sensíveis na internet pública.** Se quiser multiusuário no futuro, ative o Supabase Auth, adicione `user_id uuid references auth.users(id)` às tabelas e restrinja as políticas com `(select auth.uid()) = user_id`.
