import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addClassifierRule,
  deleteClassifierRule,
  learnRuleFromCorrection,
  loadClassifierRules,
} from './classifier.mjs';
import { loadDotEnv } from './env.mjs';
import {
  getSafePluggyStatus,
  loadPluggyConfig,
  reclassifyUncategorizedTransactions,
  savePluggyConfig,
  syncPluggyNow,
  testPluggyConnection,
} from './pluggy-sync.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

loadDotEnv(ROOT_DIR);

const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = process.env.FINANCEIRO_DATA_DIR
  ? path.resolve(process.env.FINANCEIRO_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'financeiro.json');
const PORT = Number(process.env.PORT || 3333);

const DEFAULT_CATEGORIES = [
  { name: 'Alimentação', type: 'expense', icon: 'utensils', color: '#EA580C' },
  { name: 'Moradia', type: 'expense', icon: 'home', color: '#2563EB' },
  { name: 'Transporte', type: 'expense', icon: 'car', color: '#0D9488' },
  { name: 'Saúde', type: 'expense', icon: 'heart-pulse', color: '#E11D48' },
  { name: 'Lazer', type: 'expense', icon: 'gamepad-2', color: '#7C3AED' },
  { name: 'Assinaturas', type: 'expense', icon: 'repeat', color: '#4F46E5' },
  { name: 'Educação', type: 'expense', icon: 'graduation-cap', color: '#0284C7' },
  { name: 'Outros', type: 'expense', icon: 'circle-dot', color: '#64748B' },
  { name: 'Salário', type: 'income', icon: 'wallet', color: '#16A34A' },
  { name: 'Freelance', type: 'income', icon: 'laptop', color: '#059669' },
  { name: 'Rendimentos', type: 'income', icon: 'trending-up', color: '#0D9488' },
  { name: 'Outros', type: 'income', icon: 'circle-dot', color: '#64748B' },
];

function normalizeCategoryColor(val) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  return /^#[0-9A-Fa-f]{6}$/.test(candidate) ? candidate.toUpperCase() : null;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function createSeedCategories() {
  const now = new Date().toISOString();
  return DEFAULT_CATEGORIES.map((c) => ({
    id: crypto.randomUUID(),
    name: c.name,
    type: c.type,
    icon: c.icon,
    color: c.color,
    is_archived: false,
    created_at: now,
  }));
}

function createEmptyDb() {
  return {
    categories: createSeedCategories(),
    transactions: [],
    fixedExpenses: [],
    fixedExpensePayments: [],
    investments: [],
    investmentMovements: [],
  };
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadDbFromDisk() {
  ensureDataDir();
  if (!fs.existsSync(DATA_FILE)) {
    const empty = createEmptyDb();
    persistDbSync(empty);
    return empty;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      categories: Array.isArray(parsed.categories) && parsed.categories.length > 0
        ? parsed.categories
        : createSeedCategories(),
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      fixedExpenses: Array.isArray(parsed.fixedExpenses) ? parsed.fixedExpenses : [],
      fixedExpensePayments: Array.isArray(parsed.fixedExpensePayments)
        ? parsed.fixedExpensePayments
        : [],
      investments: Array.isArray(parsed.investments) ? parsed.investments : [],
      investmentMovements: Array.isArray(parsed.investmentMovements)
        ? parsed.investmentMovements
        : [],
    };
  } catch (err) {
    console.error('[local-server] Falha ao ler data/financeiro.json, recriando base:', err);
    const empty = createEmptyDb();
    persistDbSync(empty);
    return empty;
  }
}

function persistDbSync(nextDb) {
  ensureDataDir();
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(nextDb, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
}

let db = loadDbFromDisk();
let writeQueue = Promise.resolve();
const sseClients = new Set();
let syncInProgress = false;
let autoSyncTimer = null;
let startupSyncTimer = null;

function saveDbAndBroadcast() {
  const snapshot = JSON.stringify(db, null, 2);
  writeQueue = writeQueue
    .then(async () => {
      ensureDataDir();
      const tmpFile = `${DATA_FILE}.tmp`;
      await fs.promises.writeFile(tmpFile, snapshot, 'utf8');
      await fs.promises.rename(tmpFile, DATA_FILE);
    })
    .catch((err) => {
      console.error('[local-server] Erro ao gravar data/financeiro.json:', err);
    });

  const payload = `data: ${JSON.stringify({ type: 'changed', at: new Date().toISOString() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
  return writeQueue;
}

// Heartbeat SSE a cada 25s
setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      sseClients.delete(res);
    }
  }
}, 25000).unref();

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, data) {
  setCorsHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error('Payload muito grande.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function shiftMonthKey(monthKey, delta) {
  const [yStr, mStr] = monthKey.split('-');
  const total = Number(yStr) * 12 + (Number(mStr) - 1) + delta;
  const y = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12;
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

function buildDateInMonth(monthKey, desiredDay) {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const maxDay = new Date(y, m, 0).getDate();
  const d = Math.max(1, Math.min(desiredDay, maxDay));
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function addMonthsToIso(isoDate, add) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = shiftMonthKey(`${y}-${String(m).padStart(2, '0')}`, add);
  return buildDateInMonth(target, d);
}

function generateDemoDb(baseMonthKey) {
  const now = new Date();
  const currentMonth =
    typeof baseMonthKey === 'string' && /^\d{4}-\d{2}$/.test(baseMonthKey)
      ? baseMonthKey
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    months.push(shiftMonthKey(currentMonth, -i));
  }

  const nowIso = now.toISOString();
  const categories = createSeedCategories();
  const findCat = (name, type) =>
    categories.find((c) => c.name === name && c.type === type)?.id || categories[0].id;

  const catFood = findCat('Alimentação', 'expense');
  const catHome = findCat('Moradia', 'expense');
  const catTransport = findCat('Transporte', 'expense');
  const catHealth = findCat('Saúde', 'expense');
  const catLeisure = findCat('Lazer', 'expense');
  const catSubs = findCat('Assinaturas', 'expense');
  const catEdu = findCat('Educação', 'expense');
  const catSalary = findCat('Salário', 'income');
  const catFreelance = findCat('Freelance', 'income');
  const catYield = findCat('Rendimentos', 'income');

  const fixedExpenses = [
    { id: crypto.randomUUID(), title: 'Aluguel', default_amount: 1650, category_id: catHome, due_day: 5, is_active: true, created_at: nowIso },
    { id: crypto.randomUUID(), title: 'Internet Fibra', default_amount: 119.9, category_id: catHome, due_day: 10, is_active: true, created_at: nowIso },
    { id: crypto.randomUUID(), title: 'Energia Elétrica', default_amount: 185, category_id: catHome, due_day: 15, is_active: true, created_at: nowIso },
    { id: crypto.randomUUID(), title: 'Academia', default_amount: 110, category_id: catHealth, due_day: 20, is_active: true, created_at: nowIso },
    { id: crypto.randomUUID(), title: 'Streaming & Música', default_amount: 64.9, category_id: catSubs, due_day: 22, is_active: true, created_at: nowIso },
  ];

  const fixedExpensePayments = [];
  months.forEach((monthKey, mIdx) => {
    const isCurrent = mIdx === months.length - 1;
    fixedExpenses.forEach((fe, fIdx) => {
      const isPower = fe.title === 'Energia Elétrica';
      const amount = isPower
        ? isCurrent
          ? 228.4
          : Number((fe.default_amount + ((mIdx % 3) - 1) * 18.5).toFixed(2))
        : fe.default_amount;
      const isPaid = isCurrent ? fIdx < 3 : true;
      if (!isPaid && !isPower) return;
      fixedExpensePayments.push({
        id: crypto.randomUUID(),
        fixed_expense_id: fe.id,
        month_key: monthKey,
        amount,
        is_paid: isPaid,
        paid_at: isPaid ? `${buildDateInMonth(monthKey, Math.min(fe.due_day, 18))}T12:00:00.000Z` : null,
      });
    });
  });

  const transactions = [];
  const pushTx = (tx) => {
    transactions.push({
      id: crypto.randomUUID(),
      created_at: `${tx.date}T12:00:00.000Z`,
      ...tx,
    });
  };

  const foodSamples = [42.5, 58, 39.9, 64.2, 48, 52.8];
  const marketSamples = [412.8, 385.2, 449.5, 398.1, 426.7, 368.4];
  const uberSamples = [28.4, 34.9, 22.5, 41.2, 26.8, 31.5];

  months.forEach((monthKey, idx) => {
    pushTx({ title: 'Salário mensal', amount: 5400, type: 'income', category_id: catSalary, date: buildDateInMonth(monthKey, 5), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: null });
    pushTx({ title: 'Rendimentos reserva', amount: Number((185 + idx * 14.2).toFixed(2)), type: 'income', category_id: catYield, date: buildDateInMonth(monthKey, 12), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: 'CDB liquidez diária' });
    if (idx % 2 === 1 || idx === months.length - 1) {
      pushTx({ title: 'Projeto freelance', amount: idx === months.length - 1 ? 1200 : 850, type: 'income', category_id: catFreelance, date: buildDateInMonth(monthKey, 14), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: 'Entrega de interface' });
    }
    pushTx({ title: 'Supermercado', amount: marketSamples[idx], type: 'expense', category_id: catFood, date: buildDateInMonth(monthKey, 7), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: 'Compras do mês' });
    pushTx({ title: 'Almoço trabalho', amount: foodSamples[idx], type: 'expense', category_id: catFood, date: buildDateInMonth(monthKey, 11), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: null });
    pushTx({ title: 'Uber', amount: uberSamples[idx], type: 'expense', category_id: catTransport, date: buildDateInMonth(monthKey, 13), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: null });
    pushTx({ title: 'Cinema e jantar', amount: Number((138 + (idx % 3) * 24).toFixed(2)), type: 'expense', category_id: catLeisure, date: buildDateInMonth(monthKey, 16), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: null });
    if (idx % 2 === 0) {
      pushTx({ title: 'Farmácia', amount: 76.5, type: 'expense', category_id: catHealth, date: buildDateInMonth(monthKey, 18), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: null });
    }
    if (idx === months.length - 1) {
      pushTx({ title: 'Café da tarde', amount: 24.9, type: 'expense', category_id: catFood, date: buildDateInMonth(monthKey, 17), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: null });
      pushTx({ title: 'Livro técnico', amount: 89.9, type: 'expense', category_id: catEdu, date: buildDateInMonth(monthKey, 9), is_installment: false, installment_group_id: null, installment_number: null, installment_total: null, notes: null });
    }
  });

  const addInstallments = ({ title, totalCents, count, firstDate, category_id, notes }) => {
    const groupId = crypto.randomUUID();
    const base = Math.floor(totalCents / count);
    const rem = totalCents - base * count;
    for (let i = 0; i < count; i += 1) {
      const cents = i === 0 ? base + rem : base;
      pushTx({
        title,
        amount: Number((cents / 100).toFixed(2)),
        type: 'expense',
        category_id,
        date: addMonthsToIso(firstDate, i),
        is_installment: true,
        installment_group_id: groupId,
        installment_number: i + 1,
        installment_total: count,
        notes,
      });
    }
  };

  addInstallments({
    title: 'Notebook',
    totalCents: 389900,
    count: 10,
    firstDate: buildDateInMonth(shiftMonthKey(currentMonth, -3), 10),
    category_id: catEdu,
    notes: 'Parcelamento cartão final 4021',
  });

  addInstallments({
    title: 'Tênis corrida',
    totalCents: 49990,
    count: 3,
    firstDate: buildDateInMonth(shiftMonthKey(currentMonth, -1), 15),
    category_id: catLeisure,
    notes: 'Loja esportiva',
  });

  transactions.sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : b.created_at.localeCompare(a.created_at)));

  const invNow = new Date().toISOString();
  const invCdbId = crypto.randomUUID();
  const invTesouroId = crypto.randomUUID();
  const invFiisId = crypto.randomUUID();
  const invCreatedAt = `${shiftMonthKey(currentMonth, -3)}-01T10:00:00.000Z`;
  const m2 = shiftMonthKey(currentMonth, -2);
  const m1 = shiftMonthKey(currentMonth, -1);

  const investments = [
    {
      id: invCdbId,
      name: 'Reserva Nubank CDB 100% CDI',
      category: 'fixed_income',
      institution: 'Nubank',
      current_balance: 8420.5,
      notes: 'Liquidez diária',
      is_archived: false,
      created_at: invCreatedAt,
      updated_at: invNow,
    },
    {
      id: invTesouroId,
      name: 'Tesouro Selic 2029',
      category: 'fixed_income',
      institution: 'Tesouro Direto',
      current_balance: 5280.15,
      notes: 'Objetivo médio prazo',
      is_archived: false,
      created_at: invCreatedAt,
      updated_at: invNow,
    },
    {
      id: invFiisId,
      name: 'Carteira FIIs (HGLG11 / MXRF11)',
      category: 'real_estate',
      institution: 'BTG Pactual',
      current_balance: 3145.8,
      notes: 'Renda mensal em dividendos',
      is_archived: false,
      created_at: invCreatedAt,
      updated_at: invNow,
    },
  ];

  const investmentMovements = [
    { id: crypto.randomUUID(), investment_id: invCdbId, type: 'contribution', amount: 5500, date: buildDateInMonth(m2, 5), notes: 'Saldo inicial da reserva', created_at: invNow },
    { id: crypto.randomUUID(), investment_id: invTesouroId, type: 'contribution', amount: 3500, date: buildDateInMonth(m2, 12), notes: null, created_at: invNow },
    { id: crypto.randomUUID(), investment_id: invFiisId, type: 'contribution', amount: 1950, date: buildDateInMonth(m2, 18), notes: 'Primeiras cotas', created_at: invNow },
    { id: crypto.randomUUID(), investment_id: invCdbId, type: 'contribution', amount: 1500, date: buildDateInMonth(m1, 6), notes: 'Aporte mensal', created_at: invNow },
    { id: crypto.randomUUID(), investment_id: invTesouroId, type: 'contribution', amount: 1000, date: buildDateInMonth(m1, 10), notes: null, created_at: invNow },
    { id: crypto.randomUUID(), investment_id: invFiisId, type: 'contribution', amount: 650, date: buildDateInMonth(m1, 20), notes: 'Reinvestimento', created_at: invNow },
    { id: crypto.randomUUID(), investment_id: invCdbId, type: 'contribution', amount: 1200, date: buildDateInMonth(currentMonth, 5), notes: 'Aporte mensal', created_at: invNow },
    { id: crypto.randomUUID(), investment_id: invTesouroId, type: 'contribution', amount: 600, date: buildDateInMonth(currentMonth, 12), notes: null, created_at: invNow },
    { id: crypto.randomUUID(), investment_id: invFiisId, type: 'contribution', amount: 450, date: buildDateInMonth(currentMonth, 15), notes: 'Aporte FIIs', created_at: invNow },
  ].sort((a, b) => b.date.localeCompare(a.date));

  return {
    categories,
    transactions,
    fixedExpenses,
    fixedExpensePayments,
    investments,
    investmentMovements,
  };
}

function schedulePluggyAutoSync({ runStartupCheck = false } = {}) {
  if (autoSyncTimer) {
    clearInterval(autoSyncTimer);
    autoSyncTimer = null;
  }
  if (startupSyncTimer) {
    clearTimeout(startupSyncTimer);
    startupSyncTimer = null;
  }

  if (process.env.PLUGGY_DISABLE_AUTO_SYNC === '1') {
    return;
  }

  const cfg = loadPluggyConfig(DATA_DIR);
  if (!cfg.configured || cfg.autoSyncMinutes <= 0) {
    return;
  }

  const intervalMinutes = Math.max(15, cfg.autoSyncMinutes);
  const intervalMs = intervalMinutes * 60 * 1000;

  const triggerBackgroundSync = async (reason) => {
    if (syncInProgress) return;
    syncInProgress = true;
    try {
      const result = await syncPluggyNow({ db, dataDir: DATA_DIR });
      if (result.imported > 0) {
        await saveDbAndBroadcast();
      }
      console.log(
        `[pluggy-sync] (${reason}) buscadas=${result.fetched} importadas=${result.imported} duplicadas=${result.skippedDuplicates}`
      );
    } catch (err) {
      console.error(
        `[pluggy-sync] (${reason}) falha:`,
        err instanceof Error ? err.message : err
      );
    } finally {
      syncInProgress = false;
    }
  };

  autoSyncTimer = setInterval(() => {
    void triggerBackgroundSync('auto');
  }, intervalMs);
  autoSyncTimer.unref();

  if (runStartupCheck) {
    const lastMs = cfg.lastSyncAt ? Date.parse(cfg.lastSyncAt) : 0;
    const isStale = !lastMs || Number.isNaN(lastMs) || Date.now() - lastMs >= intervalMs;
    if (isStale) {
      startupSyncTimer = setTimeout(() => {
        void triggerBackgroundSync('startup');
      }, 10000);
      startupSyncTimer.unref();
    }
  }
}

async function handleApi(req, res, pathname, reqUrl) {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // Health
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        engine: 'financeiro-local',
        dataFile: 'data/financeiro.json',
      });
    }

    // Pluggy (Meu Pluggy) integration routes
    if (pathname === '/api/pluggy/status' && req.method === 'GET') {
      return sendJson(res, 200, getSafePluggyStatus(DATA_DIR, { syncInProgress }));
    }

    if (pathname === '/api/pluggy/config' && req.method === 'PUT') {
      const body = await readJsonBody(req);
      savePluggyConfig(DATA_DIR, body);
      schedulePluggyAutoSync({ runStartupCheck: false });
      return sendJson(res, 200, getSafePluggyStatus(DATA_DIR, { syncInProgress }));
    }

    if (pathname === '/api/pluggy/test' && req.method === 'POST') {
      const result = await testPluggyConnection({ dataDir: DATA_DIR });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/pluggy/sync' && req.method === 'POST') {
      if (syncInProgress) {
        return sendError(res, 409, 'Já existe uma sincronização do Nubank em andamento.');
      }
      const body = await readJsonBody(req);
      syncInProgress = true;
      try {
        const result = await syncPluggyNow({
          db,
          dataDir: DATA_DIR,
          daysOverride: body.days,
        });
        if (
          result.imported > 0 ||
          result.importedInvestments > 0 ||
          result.syncedInvestmentAssets > 0
        ) {
          await saveDbAndBroadcast();
        }
        return sendJson(res, 200, result);
      } finally {
        syncInProgress = false;
      }
    }

    // Classifier rules & reclassification routes
    if (pathname === '/api/classifier/rules' && req.method === 'GET') {
      return sendJson(res, 200, { rules: loadClassifierRules(DATA_DIR) });
    }

    if (pathname === '/api/classifier/rules' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const created = addClassifierRule(DATA_DIR, body);
      return sendJson(res, 201, created);
    }

    const ruleMatch = pathname.match(/^\/api\/classifier\/rules\/([^/]+)$/);
    if (ruleMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(ruleMatch[1]);
      const removed = deleteClassifierRule(DATA_DIR, id);
      if (!removed) return sendError(res, 404, 'Regra não encontrada.');
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/classifier/reclassify' && req.method === 'POST') {
      const result = await reclassifyUncategorizedTransactions({
        db,
        dataDir: DATA_DIR,
      });
      if (result.updatedCount > 0) {
        await saveDbAndBroadcast();
      }
      return sendJson(res, 200, result);
    }

    // SSE real-time updates
    if (pathname === '/api/events' && req.method === 'GET') {
      setCorsHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // Full state
    if (pathname === '/api/state' && req.method === 'GET') {
      return sendJson(res, 200, db);
    }

    // Demo seed & reset
    if (pathname === '/api/demo-seed' && req.method === 'POST') {
      const body = await readJsonBody(req);
      db = generateDemoDb(body.baseMonthKey);
      await saveDbAndBroadcast();
      return sendJson(res, 200, { ok: true, state: db });
    }

    if (pathname === '/api/reset' && req.method === 'POST') {
      db = createEmptyDb();
      await saveDbAndBroadcast();
      return sendJson(res, 200, { ok: true, state: db });
    }

    // Categories
    if (pathname === '/api/categories' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const type = body.type === 'income' ? 'income' : 'expense';
      const icon = String(body.icon || 'tag');
      const color = normalizeCategoryColor(body.color);
      if (!name) return sendError(res, 400, 'Informe o nome da categoria.');
      const dup = db.categories.some(
        (c) => c.type === type && c.name.trim().toLowerCase() === name.toLowerCase()
      );
      if (dup) return sendError(res, 409, 'Já existe uma categoria com esse nome neste tipo.');
      const cat = {
        id: crypto.randomUUID(),
        name,
        type,
        icon,
        color,
        is_archived: false,
        created_at: new Date().toISOString(),
      };
      db.categories.push(cat);
      await saveDbAndBroadcast();
      return sendJson(res, 201, cat);
    }

    const catMatch = pathname.match(/^\/api\/categories\/([^/]+)$/);
    if (catMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(catMatch[1]);
      const idx = db.categories.findIndex((c) => c.id === id);
      if (idx < 0) return sendError(res, 404, 'Categoria não encontrada.');
      const body = await readJsonBody(req);
      const current = db.categories[idx];
      const nextName = body.name !== undefined ? String(body.name).trim() : current.name;
      if (!nextName) return sendError(res, 400, 'Nome da categoria não pode ser vazio.');
      const dup = db.categories.some(
        (c) =>
          c.id !== id &&
          c.type === current.type &&
          c.name.trim().toLowerCase() === nextName.toLowerCase()
      );
      if (dup) return sendError(res, 409, 'Já existe uma categoria com esse nome neste tipo.');
      const updated = {
        ...current,
        name: nextName,
        icon: body.icon !== undefined ? String(body.icon) : current.icon,
        color: body.color !== undefined ? normalizeCategoryColor(body.color) : current.color,
        is_archived:
          body.is_archived !== undefined ? Boolean(body.is_archived) : current.is_archived,
      };
      db.categories[idx] = updated;
      await saveDbAndBroadcast();
      return sendJson(res, 200, updated);
    }

    // Transactions
    if (pathname === '/api/transactions/batch' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (rows.length === 0) return sendError(res, 400, 'Nenhum lançamento enviado.');
      const now = new Date().toISOString();
      const created = rows.map((row) => ({
        id: crypto.randomUUID(),
        title: String(row.title || '').trim(),
        amount: Number(row.amount),
        type: row.type === 'income' ? 'income' : 'expense',
        category_id: String(row.category_id),
        date: String(row.date),
        is_installment: Boolean(row.is_installment),
        installment_group_id: row.installment_group_id || null,
        installment_number:
          row.installment_number !== null && row.installment_number !== undefined
            ? Number(row.installment_number)
            : null,
        installment_total:
          row.installment_total !== null && row.installment_total !== undefined
            ? Number(row.installment_total)
            : null,
        notes: row.notes ? String(row.notes).trim() : null,
        external_id: row.external_id ? String(row.external_id) : null,
        source: row.source === 'pluggy' ? 'pluggy' : 'manual',
        classification_source: row.classification_source || null,
        created_at: now,
      }));
      db.transactions.push(...created);
      await saveDbAndBroadcast();
      return sendJson(res, 201, created);
    }

    if (pathname === '/api/transactions' && req.method === 'POST') {
      const row = await readJsonBody(req);
      const created = {
        id: crypto.randomUUID(),
        title: String(row.title || '').trim(),
        amount: Number(row.amount),
        type: row.type === 'income' ? 'income' : 'expense',
        category_id: String(row.category_id),
        date: String(row.date),
        is_installment: Boolean(row.is_installment),
        installment_group_id: row.installment_group_id || null,
        installment_number:
          row.installment_number !== null && row.installment_number !== undefined
            ? Number(row.installment_number)
            : null,
        installment_total:
          row.installment_total !== null && row.installment_total !== undefined
            ? Number(row.installment_total)
            : null,
        notes: row.notes ? String(row.notes).trim() : null,
        external_id: row.external_id ? String(row.external_id) : null,
        source: row.source === 'pluggy' ? 'pluggy' : 'manual',
        classification_source: row.classification_source || null,
        created_at: new Date().toISOString(),
      };
      if (!created.title || !(created.amount > 0)) {
        return sendError(res, 400, 'Informe título e valor maior que zero.');
      }
      db.transactions.push(created);
      await saveDbAndBroadcast();
      return sendJson(res, 201, created);
    }

    const seriesMatch = pathname.match(/^\/api\/transactions\/series\/([^/]+)$/);
    if (seriesMatch && req.method === 'PATCH') {
      const groupId = decodeURIComponent(seriesMatch[1]);
      const body = await readJsonBody(req);
      let updatedCount = 0;
      db.transactions = db.transactions.map((tx) => {
        if (tx.installment_group_id !== groupId) return tx;
        updatedCount += 1;
        return {
          ...tx,
          title: body.title !== undefined ? String(body.title).trim() : tx.title,
          amount: body.amount !== undefined ? Number(body.amount) : tx.amount,
          category_id: body.category_id !== undefined ? String(body.category_id) : tx.category_id,
          notes:
            body.notes !== undefined
              ? body.notes && String(body.notes).trim()
                ? String(body.notes).trim()
                : null
              : tx.notes,
        };
      });
      await saveDbAndBroadcast();
      return sendJson(res, 200, { ok: true, updatedCount });
    }

    if (seriesMatch && req.method === 'DELETE') {
      const groupId = decodeURIComponent(seriesMatch[1]);
      db.transactions = db.transactions.filter((tx) => tx.installment_group_id !== groupId);
      await saveDbAndBroadcast();
      return sendJson(res, 200, { ok: true });
    }

    const txMatch = pathname.match(/^\/api\/transactions\/([^/]+)$/);
    if (txMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(txMatch[1]);
      const idx = db.transactions.findIndex((tx) => tx.id === id);
      if (idx < 0) return sendError(res, 404, 'Lançamento não encontrado.');
      const body = await readJsonBody(req);
      const current = db.transactions[idx];
      const updated = {
        ...current,
        title: body.title !== undefined ? String(body.title).trim() : current.title,
        amount: body.amount !== undefined ? Number(body.amount) : current.amount,
        category_id: body.category_id !== undefined ? String(body.category_id) : current.category_id,
        date: body.date !== undefined ? String(body.date) : current.date,
        notes:
          body.notes !== undefined
            ? body.notes && String(body.notes).trim()
              ? String(body.notes).trim()
              : null
            : current.notes,
        classification_source:
          body.classification_source !== undefined
            ? body.classification_source
            : current.classification_source,
      };
      db.transactions[idx] = updated;
      if (body.category_id !== undefined && updated.category_id !== current.category_id) {
        try {
          const newCat = db.categories.find((c) => c.id === updated.category_id);
          if (newCat) {
            learnRuleFromCorrection(DATA_DIR, {
              title: updated.title,
              type: updated.type,
              categoryName: newCat.name,
            });
          }
        } catch {
          // aprendizado de regra não deve bloquear a edição do lançamento
        }
      }
      await saveDbAndBroadcast();
      return sendJson(res, 200, updated);
    }

    if (txMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(txMatch[1]);
      db.transactions = db.transactions.filter((tx) => tx.id !== id);
      await saveDbAndBroadcast();
      return sendJson(res, 200, { ok: true });
    }

    // Fixed expenses
    if (pathname === '/api/fixed-expenses' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const fe = {
        id: crypto.randomUUID(),
        title: String(body.title || '').trim(),
        default_amount: Number(body.default_amount),
        category_id: String(body.category_id),
        due_day: Math.max(1, Math.min(31, Number(body.due_day) || 1)),
        is_active: true,
        created_at: new Date().toISOString(),
      };
      if (!fe.title || !(fe.default_amount > 0)) {
        return sendError(res, 400, 'Informe nome e valor padrão maior que zero.');
      }
      db.fixedExpenses.push(fe);
      await saveDbAndBroadcast();
      return sendJson(res, 201, fe);
    }

    const feMatch = pathname.match(/^\/api\/fixed-expenses\/([^/]+)$/);
    if (feMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(feMatch[1]);
      const idx = db.fixedExpenses.findIndex((f) => f.id === id);
      if (idx < 0) return sendError(res, 404, 'Gasto fixo não encontrado.');
      const body = await readJsonBody(req);
      const current = db.fixedExpenses[idx];
      const updated = {
        ...current,
        title: body.title !== undefined ? String(body.title).trim() : current.title,
        default_amount:
          body.default_amount !== undefined ? Number(body.default_amount) : current.default_amount,
        category_id: body.category_id !== undefined ? String(body.category_id) : current.category_id,
        due_day:
          body.due_day !== undefined
            ? Math.max(1, Math.min(31, Number(body.due_day) || 1))
            : current.due_day,
        is_active: body.is_active !== undefined ? Boolean(body.is_active) : current.is_active,
      };
      db.fixedExpenses[idx] = updated;
      await saveDbAndBroadcast();
      return sendJson(res, 200, updated);
    }

    // Fixed expense payments upsert
    if (pathname === '/api/fixed-payments' && req.method === 'PUT') {
      const body = await readJsonBody(req);
      const fixedExpenseId = String(body.fixedExpenseId || '');
      const monthKey = String(body.monthKey || '');
      if (!fixedExpenseId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
        return sendError(res, 400, 'Dados de pagamento inválidos.');
      }
      const existingIdx = db.fixedExpensePayments.findIndex(
        (p) => p.fixed_expense_id === fixedExpenseId && p.month_key === monthKey
      );
      const saved = {
        id: existingIdx >= 0 ? db.fixedExpensePayments[existingIdx].id : crypto.randomUUID(),
        fixed_expense_id: fixedExpenseId,
        month_key: monthKey,
        amount: Math.max(0, Number(body.amount) || 0),
        is_paid: Boolean(body.isPaid),
        paid_at: body.paidAt || null,
      };
      if (existingIdx >= 0) {
        db.fixedExpensePayments[existingIdx] = saved;
      } else {
        db.fixedExpensePayments.push(saved);
      }
      await saveDbAndBroadcast();
      return sendJson(res, 200, saved);
    }

    // Investments
    const VALID_INV_CATEGORIES = new Set([
      'fixed_income',
      'stocks',
      'real_estate',
      'funds',
      'crypto',
      'pension',
      'other',
    ]);

    if (pathname === '/api/investments' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const category = VALID_INV_CATEGORIES.has(body.category) ? body.category : 'other';
      const currentBalance = Math.max(0, Number(body.current_balance) || 0);
      if (!name) return sendError(res, 400, 'Informe o nome do investimento.');
      const now = new Date().toISOString();
      const created = {
        id: crypto.randomUUID(),
        name,
        category,
        institution: body.institution && String(body.institution).trim() ? String(body.institution).trim() : null,
        current_balance: Math.round(currentBalance * 100) / 100,
        notes: body.notes && String(body.notes).trim() ? String(body.notes).trim() : null,
        is_archived: false,
        created_at: now,
        updated_at: now,
      };
      if (!Array.isArray(db.investments)) db.investments = [];
      db.investments.push(created);
      await saveDbAndBroadcast();
      return sendJson(res, 201, created);
    }

    const invMatch = pathname.match(/^\/api\/investments\/([^/]+)$/);
    if (invMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(invMatch[1]);
      if (!Array.isArray(db.investments)) db.investments = [];
      const idx = db.investments.findIndex((i) => i.id === id);
      if (idx < 0) return sendError(res, 404, 'Investimento não encontrado.');
      const body = await readJsonBody(req);
      const current = db.investments[idx];
      const nextName = body.name !== undefined ? String(body.name).trim() : current.name;
      if (!nextName) return sendError(res, 400, 'Nome do investimento não pode ser vazio.');
      const updated = {
        ...current,
        name: nextName,
        category:
          body.category !== undefined && VALID_INV_CATEGORIES.has(body.category)
            ? body.category
            : current.category,
        institution:
          body.institution !== undefined
            ? body.institution && String(body.institution).trim()
              ? String(body.institution).trim()
              : null
            : current.institution,
        current_balance:
          body.current_balance !== undefined
            ? Math.max(0, Math.round((Number(body.current_balance) || 0) * 100) / 100)
            : current.current_balance,
        notes:
          body.notes !== undefined
            ? body.notes && String(body.notes).trim()
              ? String(body.notes).trim()
              : null
            : current.notes,
        is_archived:
          body.is_archived !== undefined ? Boolean(body.is_archived) : current.is_archived,
        updated_at: new Date().toISOString(),
      };
      db.investments[idx] = updated;
      await saveDbAndBroadcast();
      return sendJson(res, 200, updated);
    }

    if (invMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(invMatch[1]);
      if (!Array.isArray(db.investments)) db.investments = [];
      if (!Array.isArray(db.investmentMovements)) db.investmentMovements = [];
      db.investments = db.investments.filter((i) => i.id !== id);
      db.investmentMovements = db.investmentMovements.filter((m) => m.investment_id !== id);
      await saveDbAndBroadcast();
      return sendJson(res, 200, { ok: true });
    }

    // Investment movements
    if (pathname === '/api/investment-movements' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!Array.isArray(db.investments)) db.investments = [];
      if (!Array.isArray(db.investmentMovements)) db.investmentMovements = [];
      const investmentId = String(body.investment_id || '');
      const type = body.type === 'redemption' ? 'redemption' : 'contribution';
      const amount = Number(body.amount);
      const date = String(body.date || '').slice(0, 10);
      if (!investmentId || !(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return sendError(res, 400, 'Dados da movimentação inválidos.');
      }
      const invIdx = db.investments.findIndex((i) => i.id === investmentId);
      if (invIdx < 0) return sendError(res, 404, 'Investimento não encontrado.');
      const now = new Date().toISOString();
      const created = {
        id: crypto.randomUUID(),
        investment_id: investmentId,
        type,
        amount: Math.round(amount * 100) / 100,
        date,
        notes: body.notes && String(body.notes).trim() ? String(body.notes).trim() : null,
        created_at: now,
      };
      db.investmentMovements.push(created);

      if (body.syncBalance !== false) {
        const current = Number(db.investments[invIdx].current_balance) || 0;
        const next =
          type === 'contribution'
            ? Math.round((current + created.amount) * 100) / 100
            : Math.max(0, Math.round((current - created.amount) * 100) / 100);
        db.investments[invIdx] = {
          ...db.investments[invIdx],
          current_balance: next,
          updated_at: now,
        };
      }

      await saveDbAndBroadcast();
      return sendJson(res, 201, created);
    }

    const invMovMatch = pathname.match(/^\/api\/investment-movements\/([^/]+)$/);
    if (invMovMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(invMovMatch[1]);
      if (!Array.isArray(db.investmentMovements)) db.investmentMovements = [];
      const idx = db.investmentMovements.findIndex((m) => m.id === id);
      if (idx < 0) return sendError(res, 404, 'Movimentação não encontrada.');
      const body = await readJsonBody(req);
      const current = db.investmentMovements[idx];
      const updated = {
        ...current,
        investment_id:
          body.investment_id !== undefined ? String(body.investment_id) : current.investment_id,
        type:
          body.type !== undefined
            ? body.type === 'redemption'
              ? 'redemption'
              : 'contribution'
            : current.type,
        amount:
          body.amount !== undefined
            ? Math.round(Number(body.amount) * 100) / 100
            : current.amount,
        date: body.date !== undefined ? String(body.date).slice(0, 10) : current.date,
        notes:
          body.notes !== undefined
            ? body.notes && String(body.notes).trim()
              ? String(body.notes).trim()
              : null
            : current.notes,
      };
      db.investmentMovements[idx] = updated;
      await saveDbAndBroadcast();
      return sendJson(res, 200, updated);
    }

    if (invMovMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(invMovMatch[1]);
      if (!Array.isArray(db.investmentMovements)) db.investmentMovements = [];
      if (!Array.isArray(db.investments)) db.investments = [];
      const revertBalance = reqUrl?.searchParams?.get('revertBalance') === '1';
      const target = db.investmentMovements.find((m) => m.id === id);
      db.investmentMovements = db.investmentMovements.filter((m) => m.id !== id);
      if (revertBalance && target) {
        const invIdx = db.investments.findIndex((i) => i.id === target.investment_id);
        if (invIdx >= 0) {
          const current = Number(db.investments[invIdx].current_balance) || 0;
          const next =
            target.type === 'contribution'
              ? Math.max(0, Math.round((current - Number(target.amount)) * 100) / 100)
              : Math.round((current + Number(target.amount)) * 100) / 100;
          db.investments[invIdx] = {
            ...db.investments[invIdx],
            current_balance: next,
            updated_at: new Date().toISOString(),
          };
        }
      }
      await saveDbAndBroadcast();
      return sendJson(res, 200, { ok: true });
    }

    return sendError(res, 404, 'Rota da API não encontrada.');
  } catch (err) {
    console.error('[local-server] Erro em', pathname, err);
    return sendError(res, 500, err instanceof Error ? err.message : 'Erro interno do servidor.');
  }
}

function serveStatic(res, pathname) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>finances-app Local</title></head>
      <body style="font-family:system-ui,sans-serif;background:#FAFAFA;color:#111827;padding:40px;max-width:560px;margin:0 auto;">
        <h2>Build web ainda não gerado</h2>
        <p>Execute <code>npm run serve:local</code> (ou <code>npm run build:web</code>) para gerar a pasta <code>dist/</code> e abrir o aplicativo hospedado localmente.</p>
        <p>A API local já está ativa em <code>/api/health</code>.</p>
      </body></html>`);
    return;
  }

  let safePath = decodeURIComponent(pathname).replace(/^\/+/, '');
  if (!safePath) safePath = 'index.html';
  const candidate = path.resolve(DIST_DIR, safePath);

  // Evita path traversal
  if (!candidate.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let targetFile = candidate;
  if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
    // Tenta rota Expo Router estática ou fallback SPA index.html
    const htmlCandidate = path.join(DIST_DIR, safePath, 'index.html');
    const htmlExt = `${candidate}.html`;
    if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
      targetFile = htmlCandidate;
    } else if (fs.existsSync(htmlExt) && fs.statSync(htmlExt).isFile()) {
      targetFile = htmlExt;
    } else {
      targetFile = path.join(DIST_DIR, 'index.html');
    }
  }

  if (!fs.existsSync(targetFile)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = path.extname(targetFile).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isHtml = ext === '.html';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(targetFile).pipe(res);
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname.startsWith('/api/')) {
    void handleApi(req, res, reqUrl.pathname, reqUrl);
    return;
  }
  serveStatic(res, reqUrl.pathname);
});

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isMainModule) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('finances-app — Servidor Local ativo');
    console.log(`  Computador:  http://localhost:${PORT}`);
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        if (net.family === 'IPv4' && !net.internal) {
          console.log(`  Rede Wi-Fi:  http://${net.address}:${PORT}`);
        }
      }
    }
    console.log(`  Banco JSON:  ${DATA_FILE}`);
    const pluggyCfg = loadPluggyConfig(DATA_DIR);
    if (pluggyCfg.configured) {
      console.log(
        `  Meu Pluggy:  configurado (auto-sync: ${pluggyCfg.autoSyncMinutes > 0 ? `a cada ${pluggyCfg.autoSyncMinutes} min` : 'desativado'})`
      );
    } else {
      console.log('  Meu Pluggy:  não configurado (configure em Ajustes ou no .env)');
    }
    console.log('');
    schedulePluggyAutoSync({ runStartupCheck: true });
  });
}

export { server };
