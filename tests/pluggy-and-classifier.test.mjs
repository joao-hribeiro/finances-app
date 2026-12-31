import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  addClassifierRule,
  classifyTransactionsBatch,
  cleanTransactionTitle,
  loadClassifierRules,
} from '../server/classifier.mjs';
import { clearAuthCache } from '../server/pluggy-client.mjs';
import {
  reclassifyUncategorizedTransactions,
  savePluggyConfig,
  syncPluggyNow,
} from '../server/pluggy-sync.mjs';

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

describe('Classificador automático (4 camadas)', () => {
  const categories = makeCategories();

  it('limpa títulos ruidosos e prefixos de adquirentes brasileiros', () => {
    assert.equal(cleanTransactionTitle({ description: 'MP*IFOOD' }), 'Ifood');
    assert.equal(cleanTransactionTitle({ description: 'Transferência enviada pelo Pix - DROGA RAIA' }), 'Droga Raia');
    assert.equal(cleanTransactionTitle({ description: 'Compra no débito|auto Posto Lara LTDA' }), 'Auto Posto Lara LTDA');
    assert.equal(cleanTransactionTitle({ description: 'Transferência Recebida|ALEXANDRE GUIRAO' }), 'Alexandre Guirao');
    assert.equal(cleanTransactionTitle({ description: 'Compra no débito via NuPay|IFOOD' }), 'Ifood');
    assert.equal(cleanTransactionTitle({ description: 'Transferência enviada|59.468.361 NIKOLAS CARNEIRO SILVA' }), 'Nikolas Carneiro Silva');
    assert.equal(
      cleanTransactionTitle({
        merchant: { name: 'Spotify Brasil' },
        description: 'EBN*SPOTIFY',
      }),
      'Spotify Brasil'
    );
  });

  it('classifica regras brasileiras integradas e receitas pelo nome da categoria', async () => {
    const items = [
      { key: '1', title: 'MP*IFOOD', rawDescription: 'MP*IFOOD', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 45 },
      { key: '2', title: 'UBER *TRIP', rawDescription: 'UBER *TRIP', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 18 },
      { key: '3', title: 'DROGA RAIA', rawDescription: 'DROGA RAIA', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 62 },
      { key: '4', title: 'SPOTIFY', rawDescription: 'SPOTIFY', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 21.9 },
      { key: '5', title: 'SHOPEE', rawDescription: 'SHOPEE', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 89 },
      { key: '6', title: 'CINEMARK', rawDescription: 'CINEMARK', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 42 },
      { key: '7', title: 'ALUGUEL APTO', rawDescription: 'ALUGUEL APTO', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 1500 },
      { key: '8', title: 'Pix recebido', rawDescription: 'Transferência recebida pelo Pix - NATALIA SILVA', merchantName: '', payerName: 'NATALIA SILVA', pluggyCategory: '', type: 'income', amount: 500 },
    ];

    const { results } = await classifyTransactionsBatch({ items, categories });

    assert.equal(results.get('1').categoryName, 'Alimentação');
    assert.equal(results.get('2').categoryName, 'Transporte');
    assert.equal(results.get('3').categoryName, 'Saúde');
    assert.equal(results.get('4').categoryName, 'Assinaturas');
    assert.equal(results.get('5').categoryName, 'Compras');
    assert.equal(results.get('6').categoryName, 'Lazer');
    assert.equal(results.get('7').categoryName, 'Moradia');
    assert.equal(results.get('8').categoryName, 'Natália');
  });

  it('usa votação de histórico e prioriza regra aprendida/manual sobre padrão', async () => {
    const existingTransactions = [
      { id: 't1', title: 'Padaria do Zé', type: 'expense', category_id: findCatId(categories, 'Lazer', 'expense') },
      { id: 't2', title: 'Padaria do Zé', type: 'expense', category_id: findCatId(categories, 'Lazer', 'expense') },
      { id: 't3', title: 'Padaria do Zé', type: 'expense', category_id: findCatId(categories, 'Alimentação', 'expense') },
    ];

    const rules = [
      {
        id: 'r1',
        pattern: 'uber',
        matchType: 'contains',
        type: 'expense',
        categoryName: 'Lazer',
        source: 'manual',
      },
    ];

    const { results } = await classifyTransactionsBatch({
      items: [
        { key: 'h1', title: 'Padaria do Zé', rawDescription: '', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 15 },
        { key: 'm1', title: 'Uber Trip', rawDescription: '', merchantName: '', payerName: '', pluggyCategory: 'Taxi and ride-hailing', type: 'expense', amount: 22 },
        { key: 'p1', title: 'Estabelecimento Desconhecido XPTO', rawDescription: '', merchantName: '', payerName: '', pluggyCategory: 'Eating out', type: 'expense', amount: 55 },
        { key: 'p2', title: 'Mobilidade XYZ', rawDescription: '', merchantName: '', payerName: '', pluggyCategory: 'Taxi and ride-hailing', type: 'expense', amount: 19 },
      ],
      categories,
      existingTransactions,
      rules,
    });

    assert.equal(results.get('h1').source, 'history');
    assert.equal(results.get('h1').categoryName, 'Lazer');
    assert.equal(results.get('m1').source, 'rule');
    assert.equal(results.get('m1').categoryName, 'Lazer');
    assert.equal(results.get('p1').source, 'pluggy');
    assert.equal(results.get('p1').categoryName, 'Alimentação');
    assert.equal(results.get('p2').source, 'pluggy');
    assert.equal(results.get('p2').categoryName, 'Transporte');
  });

  it('usa fallback Gemini quando configurado, rejeita categoria inválida e trata erro 500', async () => {
    let shouldFail = false;
    const mockGemini = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (shouldFail) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'boom' }));
          return;
        }
        const payload = JSON.stringify([
          { id: 'ai-ok', category: 'Saúde' },
          { id: 'ai-invalid', category: 'Categoria Inexistente' },
        ]);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: payload }] } }],
          })
        );
      });
    });

    const geminiUrl = await listenServer(mockGemini);
    try {
      const okOut = await classifyTransactionsBatch({
        items: [
          { key: 'ai-ok', title: 'Estabelecimento Alfa XYZ', rawDescription: '', merchantName: 'Estabelecimento Alfa XYZ', payerName: '', pluggyCategory: '', type: 'expense', amount: 200 },
          { key: 'ai-invalid', title: 'Loja Misteriosa 123', rawDescription: '', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 30 },
        ],
        categories,
        geminiConfig: { apiKey: 'test-key', model: 'gemini-2.5-flash' },
        geminiBaseUrl: geminiUrl,
      });

      assert.equal(okOut.results.get('ai-ok').source, 'ai');
      assert.equal(okOut.results.get('ai-ok').categoryName, 'Saúde');
      assert.equal(okOut.learnedAiRules.length, 1);
      assert.equal(okOut.results.get('ai-invalid').source, 'fallback');
      assert.equal(okOut.results.get('ai-invalid').categoryName, 'Outros');

      shouldFail = true;
      const errOut = await classifyTransactionsBatch({
        items: [
          { key: 'ai-err', title: 'Outro Nome Misterioso', rawDescription: '', merchantName: '', payerName: '', pluggyCategory: '', type: 'expense', amount: 40 },
        ],
        categories,
        geminiConfig: { apiKey: 'test-key', model: 'gemini-2.5-flash' },
        geminiBaseUrl: geminiUrl,
      });

      assert.equal(errOut.results.get('ai-err').source, 'fallback');
      assert.equal(errOut.results.get('ai-err').categoryName, 'Outros');
      assert.ok(errOut.warnings.length > 0);
    } finally {
      await closeServer(mockGemini);
    }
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

  it('sincroniza conta e cartão com paginação cursor, filtros, parcelas e idempotência', async () => {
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
    assert.equal(first.importedInvestments, 1);
    assert.equal(first.skippedFiltered, 1);
    assert.equal(first.skippedDuplicates, 0);
    assert.equal(db.transactions.length, 4);
    assert.equal(db.investments.length, 1);
    assert.equal(db.investments[0].name, 'Caixinha / RDB');
    assert.equal(db.investments[0].category, 'fixed_income');
    assert.equal(db.investments[0].current_balance, 300);
    assert.equal(db.investmentMovements.length, 1);
    assert.equal(db.investmentMovements[0].type, 'contribution');
    assert.equal(db.investmentMovements[0].amount, 300);

    const uber = db.transactions.find((t) => t.external_id === 'pluggy:tx-bank-1');
    assert.ok(uber);
    assert.equal(uber.type, 'expense');
    assert.equal(uber.amount, 24.5);
    assert.equal(uber.category_id, findCatId(db.categories, 'Transporte', 'expense'));

    const natalia = db.transactions.find((t) => t.external_id === 'pluggy:tx-bank-2');
    assert.ok(natalia);
    assert.equal(natalia.type, 'income');
    assert.equal(natalia.amount, 500);
    assert.equal(natalia.category_id, findCatId(db.categories, 'Natália', 'income'));

    const kabum = db.transactions.find((t) => t.external_id === 'pluggy:tx-card-1');
    assert.ok(kabum);
    assert.equal(kabum.type, 'expense');
    assert.equal(kabum.amount, 350);
    assert.equal(kabum.is_installment, true);
    assert.equal(kabum.installment_number, 2);
    assert.equal(kabum.installment_total, 6);
    assert.match(kabum.installment_group_id, /^[0-9a-f-]{36}$/);
    assert.equal(kabum.category_id, findCatId(db.categories, 'Compras', 'expense'));

    const xpto = db.transactions.find((t) => t.external_id === 'pluggy:tx-card-2');
    assert.ok(xpto);
    assert.equal(xpto.classification_source, 'pluggy');
    assert.equal(xpto.category_id, findCatId(db.categories, 'Alimentação', 'expense'));

    // 2ª sincronização deve ser 100% idempotente (incluindo investimentos)
    const second = await syncPluggyNow({ db, dataDir: tempDir, baseUrl: pluggyBaseUrl });
    assert.equal(second.imported, 0);
    assert.equal(second.importedInvestments, 0);
    assert.equal(second.skippedDuplicates, 5);
    assert.equal(db.transactions.length, 4);
    assert.equal(db.investmentMovements.length, 1);
    assert.equal(db.investments[0].current_balance, 300);
  });

  it('roteia aplicações e resgates (CDB, Tesouro, FIIs) para Investimentos sem criar despesa', async () => {
    const invTempDir = makeTempDir('financeiro-pluggy-inv-');
    const invServer = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'POST' && url.pathname === '/auth') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ apiKey: 'inv-api-key' }));
        return;
      }
      if (url.pathname === '/accounts') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [{ id: 'acc-1', type: 'BANK', name: 'Conta BTG', currencyCode: 'BRL' }],
          })
        );
        return;
      }
      if (url.pathname === '/v2/transactions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              { id: 'i1', date: '2026-12-01T10:00:00.000Z', description: 'Aplicação CDB Liquidez Diária', amount: -1000, type: 'DEBIT', status: 'POSTED' },
              { id: 'i2', date: '2026-12-05T10:00:00.000Z', description: 'Resgate CDB Liquidez Diária', amount: 250, type: 'CREDIT', status: 'POSTED' },
              { id: 'i3', date: '2026-12-10T10:00:00.000Z', description: 'Tesouro Selic 2029', amount: -500, type: 'DEBIT', status: 'POSTED' },
              { id: 'i4', date: '2026-12-12T10:00:00.000Z', description: 'Compra de FII MXRF11', amount: -300, type: 'DEBIT', status: 'POSTED' },
            ],
            next: null,
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const invBaseUrl = await listenServer(invServer);
    try {
      savePluggyConfig(invTempDir, {
        clientId: 'cid',
        clientSecret: 'csec',
        itemId: 'item-inv',
        syncDays: 90,
      });
      const db = {
        categories: makeCategories(),
        transactions: [],
        fixedExpenses: [],
        fixedExpensePayments: [],
        investments: [],
        investmentMovements: [],
      };
      const res = await syncPluggyNow({ db, dataDir: invTempDir, baseUrl: invBaseUrl });
      assert.equal(res.imported, 0);
      assert.equal(res.importedInvestments, 4);
      assert.equal(db.transactions.length, 0);
      assert.equal(db.investmentMovements.length, 4);

      const cdb = db.investments.find((i) => i.name === 'CDB');
      assert.ok(cdb);
      assert.equal(cdb.current_balance, 750);

      const tesouro = db.investments.find((i) => i.name === 'Tesouro Direto');
      assert.ok(tesouro);
      assert.equal(tesouro.current_balance, 500);

      const fiis = db.investments.find((i) => i.name === 'FIIs');
      assert.ok(fiis);
      assert.equal(fiis.category, 'real_estate');
      assert.equal(fiis.current_balance, 300);
    } finally {
      await closeServer(invServer);
      fs.rmSync(invTempDir, { recursive: true, force: true });
    }
  });

  it('puxa carteira real via /v2/investments e /v2/investments/{id}/transactions sem duplicar com extrato', async () => {
    const apiTempDir = makeTempDir('financeiro-pluggy-inv-api-');
    let cdbBalance = 5420.75;
    const apiServer = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'POST' && url.pathname === '/auth') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ apiKey: 'inv-api-key' }));
        return;
      }
      if (url.pathname === '/accounts') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [{ id: 'acc-xp', type: 'BANK', name: 'Conta XP', currencyCode: 'BRL' }],
          })
        );
        return;
      }
      if (url.pathname === '/v2/investments') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              {
                id: 'pluggy-cdb-1',
                itemId: 'item-api',
                name: 'CDB Banco XP 110% CDI',
                type: 'FIXED_INCOME',
                subtype: 'CDB',
                institution: { name: 'XP Investimentos' },
                balance: cdbBalance,
                amountOriginal: 5000,
                rate: 110,
                rateType: 'CDI',
                dueDate: '2028-06-15T00:00:00.000Z',
                status: 'ACTIVE',
              },
              {
                id: 'pluggy-fii-1',
                itemId: 'item-api',
                name: 'Maxi Renda FII',
                code: 'MXRF11',
                type: 'EQUITY',
                subtype: 'REAL_ESTATE_FUND',
                institution: { name: 'XP Investimentos' },
                balance: 2150.4,
                amountOriginal: 2000,
                issueDate: '2026-10-01T00:00:00.000Z',
                status: 'ACTIVE',
              },
            ],
            next: null,
          })
        );
        return;
      }
      if (url.pathname === '/v2/investments/pluggy-cdb-1/transactions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              {
                id: 'invtx-1',
                type: 'BUY',
                amount: 5000,
                tradeDate: '2026-12-01T10:00:00.000Z',
                description: 'Aplicação CDB 110% CDI',
              },
              {
                id: 'invtx-tax',
                type: 'TAX',
                amount: 12.5,
                tradeDate: '2026-12-10T10:00:00.000Z',
                description: 'IOF',
              },
            ],
            next: null,
          })
        );
        return;
      }
      if (url.pathname === '/v2/investments/pluggy-fii-1/transactions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ results: [], next: null }));
        return;
      }
      if (url.pathname === '/v2/transactions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              // Esta linha do extrato corresponde à aplicação já vinda em /v2/investments:
              // não deve virar despesa nem duplicar o aporte!
              {
                id: 'bank-tx-cdb',
                date: '2026-12-01T10:00:00.000Z',
                description: 'Aplicação CDB Banco XP',
                amount: -5000,
                type: 'DEBIT',
                status: 'POSTED',
              },
            ],
            next: null,
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const apiBaseUrl = await listenServer(apiServer);
    try {
      savePluggyConfig(apiTempDir, {
        clientId: 'cid',
        clientSecret: 'csec',
        itemId: 'item-api',
        syncDays: 90,
      });
      const db = {
        categories: makeCategories(),
        transactions: [],
        fixedExpenses: [],
        fixedExpensePayments: [],
        investments: [],
        investmentMovements: [],
      };

      const first = await syncPluggyNow({ db, dataDir: apiTempDir, baseUrl: apiBaseUrl });
      assert.equal(first.imported, 0);
      assert.equal(first.syncedInvestmentAssets, 2);
      assert.equal(first.importedInvestments, 2); // 1 BUY do CDB + 1 aporte inicial do MXRF11
      assert.equal(first.skippedFiltered, 1); // linha do extrato filtrada sem duplicar
      assert.equal(db.transactions.length, 0);
      assert.equal(db.investments.length, 2);
      assert.equal(db.investmentMovements.length, 2);

      const cdb = db.investments.find((i) => i.name === 'CDB Banco XP 110% CDI');
      assert.ok(cdb);
      assert.equal(cdb.category, 'fixed_income');
      assert.equal(cdb.institution, 'XP Investimentos');
      assert.equal(cdb.current_balance, 5420.75);

      const fii = db.investments.find((i) => i.name === 'MXRF11 - Maxi Renda FII');
      assert.ok(fii);
      assert.equal(fii.category, 'real_estate');
      assert.equal(fii.current_balance, 2150.4);

      // 2ª sincronização com saldo rendido atualiza current_balance sem duplicar movimentos
      cdbBalance = 5485.1;
      const second = await syncPluggyNow({ db, dataDir: apiTempDir, baseUrl: apiBaseUrl });
      assert.equal(second.syncedInvestmentAssets, 2);
      assert.equal(second.importedInvestments, 0);
      assert.equal(db.investments.length, 2);
      assert.equal(db.investmentMovements.length, 2);
      assert.equal(cdb.current_balance, 5485.1);
    } finally {
      await closeServer(apiServer);
      fs.rmSync(apiTempDir, { recursive: true, force: true });
    }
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
            // Par Pix mesmo dia entre contas (deve filtrar ambos)
            {
              id: 'tr-pix-out',
              date: '2026-12-10T10:00:00.000Z',
              description: 'Transferência enviada pelo Pix - Conta Itaú',
              amount: -500,
              type: 'DEBIT',
              status: 'POSTED',
            },
            // Par TED com diferença de 1 dia (deve filtrar ambos)
            {
              id: 'tr-ted-out',
              date: '2026-12-11T18:00:00.000Z',
              description: 'TED enviada',
              amount: -200,
              type: 'DEBIT',
              status: 'POSTED',
            },
            // Mesmo CPF sem par na mesma sincronização (deve filtrar)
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
            // Categoria Pluggy de transferência mesma titularidade (deve filtrar)
            {
              id: 'tr-cat',
              date: '2026-12-13T09:00:00.000Z',
              description: 'Movimentação conta',
              category: 'Same person transfer',
              amount: -90,
              type: 'DEBIT',
              status: 'POSTED',
            },
            // Coincidência NÃO transferência: compra no débito na padaria (deve manter)
            {
              id: 'keep-padaria',
              date: '2026-12-14T08:00:00.000Z',
              description: 'Compra no débito - Padaria Central',
              amount: -25,
              type: 'DEBIT',
              status: 'POSTED',
            },
            // Despesa que bate com estorno no cartão (não deve parear com CREDIT card)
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
            // Coincidência de valor/data com a padaria, mas padaria não é transferência (deve manter)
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

      // Quando desativado, nada deve ser filtrado como transferência interna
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

describe('API do servidor local (segurança, aprendizado automático e reclassificação)', () => {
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

  it('nunca expõe clientSecret nem geminiApiKey em GET /api/pluggy/status', async () => {
    const putRes = await fetch(`${serverUrl}/api/pluggy/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: 'client-id-super-1234',
        clientSecret: 'super-secret-value-9876',
        itemId: 'item-id-5555',
        geminiApiKey: 'AIzaSySecretKey-4321',
      }),
    });
    assert.equal(putRes.status, 200);
    const rawPut = await putRes.text();
    assert.ok(!rawPut.includes('super-secret-value-9876'));
    assert.ok(!rawPut.includes('AIzaSySecretKey-4321'));

    const statusRes = await fetch(`${serverUrl}/api/pluggy/status`);
    assert.equal(statusRes.status, 200);
    const rawStatus = await statusRes.text();
    assert.ok(!rawStatus.includes('super-secret-value-9876'));
    assert.ok(!rawStatus.includes('AIzaSySecretKey-4321'));

    const status = JSON.parse(rawStatus);
    assert.equal(status.configured, true);
    assert.equal(status.hasClientSecret, true);
    assert.equal(status.clientSecretHint, '••••9876');
    assert.equal(status.hasGeminiKey, true);
    assert.equal(status.geminiKeyHint, '••••4321');
  });

  it('aprende regra ao alterar categoria via PATCH e reclassifica Outros', async () => {
    const state = await (await fetch(`${serverUrl}/api/state`)).json();
    const catOutros = state.categories.find((c) => c.type === 'expense' && c.name === 'Outros');
    const catSaude = state.categories.find((c) => c.type === 'expense' && c.name === 'Saúde');

    const createRes = await fetch(`${serverUrl}/api/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Laboratório Nova Vida',
        amount: 120,
        type: 'expense',
        category_id: catOutros.id,
        date: '2026-12-15',
        notes: 'Nubank · Cartão · Revisar categoria',
        source: 'pluggy',
        classification_source: 'fallback',
      }),
    });
    assert.equal(createRes.status, 201);
    const tx = await createRes.json();

    const patchRes = await fetch(`${serverUrl}/api/transactions/${tx.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category_id: catSaude.id }),
    });
    assert.equal(patchRes.status, 200);

    const rules = loadClassifierRules(tempDir);
    const learned = rules.find((r) => r.pattern === 'laboratorio nova vida');
    assert.ok(learned);
    assert.equal(learned.source, 'learned');
    assert.equal(learned.categoryName, 'Saúde');

    // Adiciona outro item em "Outros" e testa /api/classifier/reclassify
    addClassifierRule(tempDir, {
      pattern: 'cantina da maria',
      type: 'expense',
      categoryName: 'Alimentação',
      source: 'manual',
    });

    await fetch(`${serverUrl}/api/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Cantina da Maria',
        amount: 22,
        type: 'expense',
        category_id: catOutros.id,
        date: '2026-12-16',
        notes: 'Nubank · Conta · Revisar categoria',
      }),
    });

    const reclassifyRes = await fetch(`${serverUrl}/api/classifier/reclassify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(reclassifyRes.status, 200);
    const reclassifyData = await reclassifyRes.json();
    assert.equal(reclassifyData.updatedCount, 1);

    const afterState = await (await fetch(`${serverUrl}/api/state`)).json();
    const cantina = afterState.transactions.find((t) => t.title === 'Cantina da Maria');
    assert.ok(cantina);
    assert.equal(cantina.notes, 'Nubank · Conta · Auto (Regras)');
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

  it('reclassifyUncategorizedTransactions funciona também direto no módulo', async () => {
    const categories = makeCategories();
    const catOutros = findCatId(categories, 'Outros', 'expense');
    const localDb = {
      categories,
      transactions: [
        {
          id: 'tx-rec-1',
          title: 'Drogasil',
          amount: 40,
          type: 'expense',
          category_id: catOutros,
          date: '2026-12-10',
          notes: 'Nubank · Cartão · Revisar categoria',
        },
      ],
    };
    const res = await reclassifyUncategorizedTransactions({ db: localDb, dataDir: tempDir });
    assert.equal(res.updatedCount, 1);
    assert.equal(localDb.transactions[0].category_id, findCatId(categories, 'Saúde', 'expense'));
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
