import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { clearAuthCache } from '../server/pluggy-client.mjs';
import { savePluggyConfig, syncPluggyNow } from '../server/pluggy-sync.mjs';
import { cleanTransactionTitle } from '../src/shared/pluggy/transform.ts';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeCategories() {
  const specs = [
    ['Alimentação', 'expense'],
    ['Moradia', 'expense'],
    ['Transporte', 'expense'],
    ['Saúde', 'expense'],
    ['Lazer', 'expense'],
    ['Assinaturas', 'expense'],
    ['Educação', 'expense'],
    ['Compras', 'expense'],
    ['Outros', 'expense'],
    ['Natália', 'income'],
    ['Tia Rosália', 'income'],
    ['Salário', 'income'],
    ['Freelance', 'income'],
    ['Rendimentos', 'income'],
    ['Outros', 'income'],
  ];
  return specs.map(([name, type], idx) => ({
    id: `cat-${idx}-${type}`,
    name,
    type,
    icon: 'tag',
    is_archived: false,
    created_at: '2026-01-01T00:00:00.000Z',
  }));
}

function findCatId(categories, name, type) {
  const found = categories.find((c) => c.name === name && c.type === type);
  assert.ok(found, `Categoria esperada não encontrada: ${name}/${type}`);
  return found.id;
}

function listenServer(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

describe('Limpeza de títulos (transform Pluggy)', () => {
  it('limpa títulos ruidosos e prefixos de adquirentes brasileiros', () => {
    assert.equal(cleanTransactionTitle({ description: 'MP*IFOOD' }), 'Ifood');
    assert.equal(
      cleanTransactionTitle({ description: 'Transferência enviada pelo Pix - DROGA RAIA' }),
      'Droga Raia'
    );
    assert.equal(
      cleanTransactionTitle({ description: 'Compra no débito|auto Posto Lara LTDA' }),
      'Auto Posto Lara LTDA'
    );
    assert.equal(
      cleanTransactionTitle({ description: 'Transferência Recebida|ALEXANDRE GUIRAO' }),
      'Alexandre Guirao'
    );
    assert.equal(
      cleanTransactionTitle({ description: 'Compra no débito via NuPay|IFOOD' }),
      'Ifood'
    );
    assert.equal(
      cleanTransactionTitle({ description: 'Transferência enviada|59.468.361 NIKOLAS CARNEIRO SILVA' }),
      'Nikolas Carneiro Silva'
    );
    assert.equal(
      cleanTransactionTitle({
        merchant: { name: 'Spotify Brasil' },
        description: 'EBN*SPOTIFY',
      }),
      'Spotify Brasil'
    );
  });
});

describe('Sincronização Meu Pluggy (E2E com mock HTTP)', () => {
  let mockPluggy;
  let pluggyBaseUrl;
  let tempDir;

  before(async () => {
    tempDir = makeTempDir('financeiro-pluggy-test-');
    clearAuthCache();

    mockPluggy = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (req.method === 'POST' && url.pathname === '/auth') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const parsed = JSON.parse(body || '{}');
          if (parsed.clientId === 'cid-ok' && parsed.clientSecret === 'csec-ok') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ apiKey: 'fake-api-key-123' }));
          } else {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ message: 'Invalid credentials' }));
          }
        });
        return;
      }

      if (req.headers['x-api-key'] !== 'fake-api-key-123') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Forbidden' }));
        return;
      }

      if (url.pathname === '/items/item-1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'item-1',
            status: 'UPDATED',
            executionStatus: 'SUCCESS',
            connector: { name: 'MeuPluggy' },
          })
        );
        return;
      }

      if (url.pathname === '/accounts') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              { id: 'acc-bank', type: 'BANK', name: 'Conta do Nubank', balance: 1200.5, currencyCode: 'BRL' },
              { id: 'acc-card', type: 'CREDIT', name: 'Cartão Nubank', balance: 450.0, currencyCode: 'BRL' },
            ],
          })
        );
        return;
      }

      if (url.pathname === '/v2/transactions') {
        const forbidden = ['pageSize', 'from', 'to', 'page'].filter((p) => url.searchParams.has(p));
        if (forbidden.length > 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: `Query parameters ${forbidden.map((p) => `'${p}'`).join(', ')} are not accepted by this endpoint`,
            })
          );
          return;
        }
        const accountId = url.searchParams.get('accountId');
        const after = url.searchParams.get('after');

        if (accountId === 'acc-bank' && !after) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              results: [
                {
                  id: 'tx-bank-1',
                  date: '2026-12-10T10:00:00.000Z',
                  description: 'Transferência enviada pelo Pix - UBER',
                  amount: -24.5,
                  type: 'DEBIT',
                  status: 'POSTED',
                },
                {
                  id: 'tx-bank-filter-1',
                  date: '2026-12-11T10:00:00.000Z',
                  description: 'Pagamento de fatura',
                  amount: -450,
                  type: 'DEBIT',
                  status: 'POSTED',
                },
                {
                  id: 'tx-bank-filter-2',
                  date: '2026-12-11T11:00:00.000Z',
                  description: 'Aplicação RDB Caixinha',
                  amount: -300,
                  type: 'DEBIT',
                  status: 'POSTED',
                },
              ],
              next: `?accountId=acc-bank&after=page2`,
            })
          );
          return;
        }

        if (accountId === 'acc-bank' && after === 'page2') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              results: [
                {
                  id: 'tx-bank-2',
                  date: '2026-12-12T12:00:00.000Z',
                  description: 'Transferência recebida pelo Pix - Natalia Silva',
                  paymentData: { payer: { name: 'Natalia Silva' } },
                  amount: 500,
                  type: 'CREDIT',
                  status: 'POSTED',
                },
              ],
              next: null,
            })
          );
          return;
        }

        if (accountId === 'acc-card') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              results: [
                {
                  id: 'tx-card-1',
                  date: '2026-12-13T14:00:00.000Z',
                  description: 'KABUM',
                  amount: 350.0,
                  type: 'DEBIT',
                  status: 'POSTED',
                  creditCardMetadata: {
                    installmentNumber: 2,
                    totalInstallments: 6,
                    purchaseDate: '2026-11-13T14:00:00.000Z',
                  },
                },
                {
                  id: 'tx-card-2',
                  date: '2026-12-14T15:00:00.000Z',
                  description: 'XPTO SERVICOS LTDA',
                  amount: 80.0,
                  type: 'DEBIT',
                  status: 'POSTED',
                  category: 'Eating out',
                },
              ],
              next: null,
            })
          );
          return;
        }
      }

      res.writeHead(404);
      res.end();
    });

    pluggyBaseUrl = await listenServer(mockPluggy);
  });

  after(async () => {
    await closeServer(mockPluggy);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('sincroniza conta e cartão com paginação cursor, filtros, parcelas, idempotência e categoria padrão Outros', async () => {
    savePluggyConfig(tempDir, {
      clientId: 'cid-ok',
      clientSecret: 'csec-ok',
      itemId: 'item-1',
      syncDays: 90,
      ignoreCreditCardPayments: true,
      ignoreInternalTransfers: true,
    });

    const db = {
      categories: makeCategories(),
      transactions: [],
      fixedExpenses: [],
      fixedExpensePayments: [],
    };

    const first = await syncPluggyNow({ db, dataDir: tempDir, baseUrl: pluggyBaseUrl });
    assert.equal(first.fetched, 6);
    assert.equal(first.imported, 4);
    assert.equal(first.skippedFiltered, 2);
    assert.equal(first.skippedDuplicates, 0);
    assert.equal(first.classifiedBy.fallback, 4);
    assert.equal(db.transactions.length, 4);

    const outrosExpenseId = findCatId(db.categories, 'Outros', 'expense');
    const outrosIncomeId = findCatId(db.categories, 'Outros', 'income');

    const uber = db.transactions.find((t) => t.external_id === 'pluggy:tx-bank-1');
    assert.ok(uber);
    assert.equal(uber.type, 'expense');
    assert.equal(uber.amount, 24.5);
    assert.equal(uber.category_id, outrosExpenseId);
    assert.equal(uber.classification_source, 'fallback');

    const natalia = db.transactions.find((t) => t.external_id === 'pluggy:tx-bank-2');
    assert.ok(natalia);
    assert.equal(natalia.type, 'income');
    assert.equal(natalia.amount, 500);
    assert.equal(natalia.category_id, outrosIncomeId);

    const kabum = db.transactions.find((t) => t.external_id === 'pluggy:tx-card-1');
    assert.ok(kabum);
    assert.equal(kabum.type, 'expense');
    assert.equal(kabum.amount, 350);
    assert.equal(kabum.is_installment, true);
    assert.equal(kabum.installment_number, 2);
    assert.equal(kabum.installment_total, 6);
    assert.match(kabum.installment_group_id, /^[0-9a-f-]{36}$/);
    assert.equal(kabum.category_id, outrosExpenseId);

    const xpto = db.transactions.find((t) => t.external_id === 'pluggy:tx-card-2');
    assert.ok(xpto);
    assert.equal(xpto.category_id, outrosExpenseId);
    assert.equal(xpto.notes, 'Nubank · Cartão · Revisar categoria');

    // 2ª sincronização deve ser 100% idempotente
    const second = await syncPluggyNow({ db, dataDir: tempDir, baseUrl: pluggyBaseUrl });
    assert.equal(second.imported, 0);
    assert.equal(second.skippedDuplicates, 4);
    assert.equal(db.transactions.length, 4);
  });

  it('desconsidera movimentações entre contas próprias (par entre contas, mesmo CPF e categoria)', async () => {
    const transferTempDir = makeTempDir('financeiro-pluggy-transfers-');
    const transferServer = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'POST' && url.pathname === '/auth') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ apiKey: 'transfer-api-key' }));
        return;
      }
      if (url.pathname === '/accounts') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              { id: 'acc-nubank', type: 'BANK', name: 'Nubank', currencyCode: 'BRL', taxNumber: '123.456.789-00' },
              { id: 'acc-itau', type: 'BANK', name: 'Itaú', currencyCode: 'BRL', taxNumber: '123.456.789-00' },
              { id: 'acc-card-2', type: 'CREDIT', name: 'Cartão', currencyCode: 'BRL' },
            ],
          })
        );
        return;
      }
      if (url.pathname === '/v2/transactions') {
        const accountId = url.searchParams.get('accountId');
        const byAccount = {
          'acc-nubank': [
            {
              id: 'tr-pix-out',
              date: '2026-12-10T10:00:00.000Z',
              description: 'Transferência enviada pelo Pix - Conta Itaú',
              amount: -500,
              type: 'DEBIT',
              status: 'POSTED',
            },
            {
              id: 'tr-ted-out',
              date: '2026-12-11T18:00:00.000Z',
              description: 'TED enviada',
              amount: -200,
              type: 'DEBIT',
              status: 'POSTED',
            },
            {
              id: 'tr-same-cpf',
              date: '2026-12-12T09:00:00.000Z',
              description: 'Transferência enviada pelo Pix',
              paymentData: {
                payer: { name: 'Usuário', documentNumber: { value: '123.456.789-00' } },
                receiver: { name: 'Usuário', documentNumber: { value: '12345678900' } },
              },
              amount: -150,
              type: 'DEBIT',
              status: 'POSTED',
            },
            {
              id: 'tr-cat',
              date: '2026-12-13T09:00:00.000Z',
              description: 'Movimentação conta',
              category: 'Same person transfer',
              amount: -90,
              type: 'DEBIT',
              status: 'POSTED',
            },
            {
              id: 'keep-padaria',
              date: '2026-12-14T08:00:00.000Z',
              description: 'Compra no débito - Padaria Central',
              amount: -25,
              type: 'DEBIT',
              status: 'POSTED',
            },
            {
              id: 'keep-bank-vs-card',
              date: '2026-12-15T10:00:00.000Z',
              description: 'Transferência enviada pelo Pix - Loja X',
              amount: -77,
              type: 'DEBIT',
              status: 'POSTED',
            },
          ],
          'acc-itau': [
            {
              id: 'tr-pix-in',
              date: '2026-12-10T10:05:00.000Z',
              description: 'Transferência recebida pelo Pix - Conta Nubank',
              amount: 500,
              type: 'CREDIT',
              status: 'POSTED',
            },
            {
              id: 'tr-ted-in',
              date: '2026-12-12T08:00:00.000Z',
              description: 'TED recebida',
              amount: 200,
              type: 'CREDIT',
              status: 'POSTED',
            },
            {
              id: 'keep-reembolso',
              date: '2026-12-14T12:00:00.000Z',
              description: 'Transferência recebida pelo Pix - João Amigo',
              amount: 25,
              type: 'CREDIT',
              status: 'POSTED',
            },
          ],
          'acc-card-2': [
            {
              id: 'keep-card-refund',
              date: '2026-12-15T11:00:00.000Z',
              description: 'Estorno Loja X',
              amount: -77,
              type: 'CREDIT',
              status: 'POSTED',
            },
          ],
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ results: byAccount[accountId] || [], next: null }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const url = await listenServer(transferServer);
    try {
      clearAuthCache();
      savePluggyConfig(transferTempDir, {
        clientId: 'cid-t',
        clientSecret: 'csec-t',
        itemId: 'item-t',
        syncDays: 90,
        ignoreCreditCardPayments: true,
        ignoreInternalTransfers: true,
      });

      const dbOn = { categories: makeCategories(), transactions: [], fixedExpenses: [], fixedExpensePayments: [] };
      const resOn = await syncPluggyNow({ db: dbOn, dataDir: transferTempDir, baseUrl: url });
      assert.equal(resOn.fetched, 10);
      assert.equal(resOn.skippedFiltered, 6);
      assert.equal(resOn.imported, 4);
      const importedIds = dbOn.transactions.map((t) => t.external_id).sort();
      assert.deepEqual(importedIds, [
        'pluggy:keep-bank-vs-card',
        'pluggy:keep-card-refund',
        'pluggy:keep-padaria',
        'pluggy:keep-reembolso',
      ]);

      savePluggyConfig(transferTempDir, { ignoreInternalTransfers: false });
      const dbOff = { categories: makeCategories(), transactions: [], fixedExpenses: [], fixedExpensePayments: [] };
      const resOff = await syncPluggyNow({ db: dbOff, dataDir: transferTempDir, baseUrl: url });
      assert.equal(resOff.skippedFiltered, 0);
      assert.equal(resOff.imported, 10);
    } finally {
      await closeServer(transferServer);
      fs.rmSync(transferTempDir, { recursive: true, force: true });
    }
  });
});

describe('API do servidor local (segurança e categorias)', () => {
  let tempDir;
  let serverUrl;
  let localServer;

  before(async () => {
    tempDir = makeTempDir('financeiro-server-test-');
    process.env.FINANCEIRO_DATA_DIR = tempDir;
    process.env.PLUGGY_DISABLE_AUTO_SYNC = '1';
    const mod = await import(`../server/local-server.mjs?test=${Date.now()}`);
    localServer = mod.server;
    serverUrl = await listenServer(localServer);
  });

  after(async () => {
    await closeServer(localServer);
    delete process.env.FINANCEIRO_DATA_DIR;
    delete process.env.PLUGGY_DISABLE_AUTO_SYNC;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('nunca expõe clientSecret em GET /api/pluggy/status', async () => {
    const putRes = await fetch(`${serverUrl}/api/pluggy/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: 'client-id-super-1234',
        clientSecret: 'super-secret-value-9876',
        itemId: 'item-id-5555',
      }),
    });
    assert.equal(putRes.status, 200);
    const rawPut = await putRes.text();
    assert.ok(!rawPut.includes('super-secret-value-9876'));

    const statusRes = await fetch(`${serverUrl}/api/pluggy/status`);
    assert.equal(statusRes.status, 200);
    const rawStatus = await statusRes.text();
    assert.ok(!rawStatus.includes('super-secret-value-9876'));

    const status = JSON.parse(rawStatus);
    assert.equal(status.configured, true);
    assert.equal(status.hasClientSecret, true);
    assert.equal(status.clientSecretHint, '••••9876');
  });

  it('persiste e atualiza color em POST /api/categories e PATCH /api/categories/:id', async () => {
    const createRes = await fetch(`${serverUrl}/api/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Pets',
        type: 'expense',
        icon: 'tag',
        color: '#7c3aed',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.color, '#7C3AED');

    const patchRes = await fetch(`${serverUrl}/api/categories/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ color: 'e11d48' }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.color, '#E11D48');

    const stateRes = await fetch(`${serverUrl}/api/state`);
    const state = await stateRes.json();
    const found = state.categories.find((c) => c.id === created.id);
    assert.ok(found);
    assert.equal(found.color, '#E11D48');
  });
});

describe('Configuração Android e workflow GitHub Actions', () => {
  it('app.json define package e versionCode para Android', () => {
    const appJson = JSON.parse(fs.readFileSync(path.resolve('app.json'), 'utf8'));
    assert.equal(appJson.expo.android.package, 'com.financeiro.app');
    assert.ok(Number.isInteger(appJson.expo.android.versionCode));
    assert.equal(appJson.expo.ios.bundleIdentifier, 'com.financeiro.app');
  });

  it('workflow build-android-apk.yml contém gatilho main, prebuild, assembleRelease e publicação', () => {
    const wfPath = path.resolve('.github/workflows/build-android-apk.yml');
    assert.ok(fs.existsSync(wfPath), 'Workflow .github/workflows/build-android-apk.yml não encontrado');
    const content = fs.readFileSync(wfPath, 'utf8');
    assert.match(content, /branches:\s*\[\s*main\s*\]/);
    assert.match(content, /npx expo prebuild --platform android/);
    assert.match(content, /\.\/gradlew assembleRelease/);
    assert.match(content, /actions\/upload-artifact@v4/);
    assert.match(content, /gh release (create|edit|upload)/);
  });

  it('não injeta credenciais de armazenamento em tempo de compilação (workflow, supabase e storageMode)', () => {
    const forbidden = [
      'EXPO_PUBLIC_SUPABASE_URL',
      'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      'EXPO_PUBLIC_LOCAL_API_URL',
      'EXPO_PUBLIC_STORAGE_MODE',
    ];
    const filesToCheck = [
      '.github/workflows/build-android-apk.yml',
      'src/lib/supabase.ts',
      'src/lib/storageMode.ts',
    ];
    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.resolve(relPath), 'utf8');
      for (const token of forbidden) {
        assert.ok(
          !content.includes(token),
          `${relPath} não deveria referenciar ${token}`
        );
      }
    }
  });
});
