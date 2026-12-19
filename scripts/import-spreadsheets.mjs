import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'financeiro.json');
const SQL_SEED_FILE = path.join(ROOT_DIR, 'supabase', 'import-seed.sql');

// Deterministic UUIDv5-like (SHA-256) so re-runs and SQL ON CONFLICT DO NOTHING are idempotent
function detUuid(key) {
  const hash = crypto.createHash('sha256').update(`financeiro:${key}`).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function daysInMonth(year, month1) {
  return new Date(year, month1, 0).getDate();
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatBr(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function clampDateToMonth(iso, monthKey) {
  const [targetY, targetM] = monthKey.split('-').map(Number);
  const start = `${monthKey}-01`;
  const end = `${monthKey}-${pad2(daysInMonth(targetY, targetM))}`;
  if (iso < start) return { date: start, clamped: true, originalDate: iso };
  if (iso > end) return { date: end, clamped: true, originalDate: iso };
  return { date: iso, clamped: false, originalDate: iso };
}

const DAY_OFFSET = {
  dom: 0,
  seg: 1,
  ter: 2,
  qua: 3,
  qui: 4,
  sex: 5,
  sab: 6,
};

// -----------------------------------------------------------------------------
// 1. Categorias
// -----------------------------------------------------------------------------
const CATEGORY_SPECS = [
  // Despesas
  { name: 'Alimentação', type: 'expense', icon: 'utensils' },
  { name: 'Moradia', type: 'expense', icon: 'home' },
  { name: 'Transporte', type: 'expense', icon: 'car' },
  { name: 'Saúde', type: 'expense', icon: 'heart-pulse' },
  { name: 'Lazer', type: 'expense', icon: 'gamepad-2' },
  { name: 'Assinaturas', type: 'expense', icon: 'repeat' },
  { name: 'Educação', type: 'expense', icon: 'graduation-cap' },
  { name: 'Compras', type: 'expense', icon: 'shopping-bag' },
  { name: 'Outros', type: 'expense', icon: 'circle-dot' },
  // Receitas
  { name: 'Natália', type: 'income', icon: 'wallet' },
  { name: 'Tia Rosália', type: 'income', icon: 'gift' },
  { name: 'Tia Myriam', type: 'income', icon: 'gift' },
  { name: 'Mãe', type: 'income', icon: 'wallet' },
  { name: 'Mês Anterior', type: 'income', icon: 'piggy-bank' },
  { name: 'Salário', type: 'income', icon: 'wallet' },
  { name: 'Freelance', type: 'income', icon: 'laptop' },
  { name: 'Rendimentos', type: 'income', icon: 'trending-up' },
  { name: 'Outros', type: 'income', icon: 'circle-dot' },
];

const categories = CATEGORY_SPECS.map((spec) => ({
  id: detUuid(`cat:${spec.type}:${spec.name}`),
  name: spec.name,
  type: spec.type,
  icon: spec.icon,
  is_archived: false,
  created_at: '2026-04-01T00:00:00.000Z',
}));

function catId(type, name) {
  const found = categories.find((c) => c.type === type && c.name === name);
  if (!found) throw new Error(`Categoria não encontrada: ${type}/${name}`);
  return found.id;
}

// Categorização das planilhas antigas (Abril–Agosto), seguindo o padrão real de Set–Nov
function inferExpenseCategory(title) {
  const key = title.trim().toLowerCase();

  if (['.99', 'uber', 'carona', 'passagem'].includes(key)) return 'Transporte';

  if (
    [
      'mercado', 'padaria', 'cantina', 'ifood', 'ru', 'almoço', 'janta',
      'salgado', "mcdonald's", 'mcdonalds', 'mc', 'bk', 'hambúrguer', 'hamburguer',
      'pastel', 'pastelaria', 'pizza', 'pizzaria', 'brownie', 'bolo', 'doce',
      'chocolate', 'cookie', 'empada', 'sorvete', 'casquinha', 'açaí', 'acai',
      'chup-chup', 'alfajor', 'lanche', 'café', 'café + brownie', 'água', 'agua',
      'coca', 'monster', 'mate', 'limão', 'limao', 'digão', 'digao', 'americanas',
      'zé glamer', 'ze glamer',
    ].includes(key)
  ) {
    return 'Alimentação';
  }

  if (['cinema', 'cerveja', 'bebida', 'alcooteia', 'uai beach', 'corvus'].includes(key)) {
    return 'Lazer';
  }

  if (['farmácia', 'fármacia', 'farmacia', 'academia', 'pomada'].includes(key)) {
    return 'Saúde';
  }

  if (['livro', 'curso', 'xerox', 'kalunga'].includes(key)) {
    return 'Educação';
  }

  if (['disney+'].includes(key)) {
    return 'Assinaturas';
  }

  if (
    ['shopee', 'shein', 'camisa', 'camisa rinobot', 'lojas brasil', 'compra', 'compra pai'].includes(key)
  ) {
    return 'Compras';
  }

  if (['cabelo', 'corte cabelo', 'caridade', 'rcx', 'gasto sem descrição'].includes(key)) {
    return 'Outros';
  }

  throw new Error(`Sem categoria mapeada para gasto antigo: "${title}"`);
}

// -----------------------------------------------------------------------------
// 2. Gastos Fixos consolidados + pagamentos mensais (2026-04 .. 2026-11)
// -----------------------------------------------------------------------------
const fixedExpenses = [
  {
    id: detUuid('fixed:internet-prime'),
    title: 'Internet + Prime Video',
    default_amount: 113.9,
    category_id: catId('expense', 'Assinaturas'),
    due_day: 10,
    is_active: true,
    created_at: '2026-04-01T00:00:00.000Z',
  },
  {
    id: detUuid('fixed:academia'),
    title: 'Academia',
    default_amount: 160.0,
    category_id: catId('expense', 'Saúde'),
    due_day: 5,
    is_active: true,
    created_at: '2026-04-01T00:00:00.000Z',
  },
  {
    id: detUuid('fixed:telefone'),
    title: 'Telefone',
    default_amount: 41.0,
    category_id: catId('expense', 'Assinaturas'),
    due_day: 15,
    is_active: true,
    created_at: '2026-04-01T00:00:00.000Z',
  },
  {
    id: detUuid('fixed:spotify'),
    title: 'Spotify',
    default_amount: 6.83,
    category_id: catId('expense', 'Assinaturas'),
    due_day: 20,
    is_active: true,
    created_at: '2026-04-01T00:00:00.000Z',
  },
  {
    id: detUuid('fixed:google-ai-pro'),
    title: 'Google AI Pro',
    default_amount: 23.99,
    category_id: catId('expense', 'Assinaturas'),
    due_day: 25,
    is_active: true,
    created_at: '2026-09-01T00:00:00.000Z',
  },
];

const FIXED_ID = {
  internet: fixedExpenses[0].id,
  academia: fixedExpenses[1].id,
  telefone: fixedExpenses[2].id,
  spotify: fixedExpenses[3].id,
  googleAi: fixedExpenses[4].id,
};

const FIXED_DUE_DAY = {
  internet: 10,
  academia: 5,
  telefone: 15,
  spotify: 20,
  googleAi: 25,
};

const fixedPaymentSpecs = [
  // Abril 2026
  { month: '2026-04', key: 'internet', amount: 76.73, isPaid: true },
  { month: '2026-04', key: 'academia', amount: 160.0, isPaid: false },
  { month: '2026-04', key: 'spotify', amount: 6.8, isPaid: true },
  { month: '2026-04', key: 'telefone', amount: 41.0, isPaid: true },
  // Maio 2026
  { month: '2026-05', key: 'internet', amount: 100.0, isPaid: true },
  { month: '2026-05', key: 'academia', amount: 160.0, isPaid: true },
  { month: '2026-05', key: 'spotify', amount: 13.6, isPaid: true },
  { month: '2026-05', key: 'telefone', amount: 41.0, isPaid: true },
  // Junho 2026
  { month: '2026-06', key: 'internet', amount: 100.0, isPaid: true },
  { month: '2026-06', key: 'academia', amount: 160.0, isPaid: true },
  { month: '2026-06', key: 'spotify', amount: 6.83, isPaid: true },
  { month: '2026-06', key: 'telefone', amount: 41.0, isPaid: true },
  // Julho 2026
  { month: '2026-07', key: 'internet', amount: 100.0, isPaid: true },
  { month: '2026-07', key: 'academia', amount: 160.0, isPaid: true },
  { month: '2026-07', key: 'spotify', amount: 6.83, isPaid: true },
  { month: '2026-07', key: 'telefone', amount: 41.0, isPaid: true },
  // Agosto 2026
  { month: '2026-08', key: 'internet', amount: 100.0, isPaid: true },
  { month: '2026-08', key: 'academia', amount: 160.0, isPaid: true },
  { month: '2026-08', key: 'spotify', amount: 6.83, isPaid: true },
  { month: '2026-08', key: 'telefone', amount: 41.0, isPaid: true },
  // Setembro 2026
  { month: '2026-09', key: 'internet', amount: 100.0, isPaid: true },
  { month: '2026-09', key: 'academia', amount: 160.0, isPaid: true },
  { month: '2026-09', key: 'telefone', amount: 41.0, isPaid: true },
  { month: '2026-09', key: 'spotify', amount: 6.83, isPaid: false },
  { month: '2026-09', key: 'googleAi', amount: 23.99, isPaid: false },
  // Outubro 2026
  { month: '2026-10', key: 'internet', amount: 113.9, isPaid: true },
  { month: '2026-10', key: 'academia', amount: 160.0, isPaid: true },
  { month: '2026-10', key: 'telefone', amount: 41.0, isPaid: true },
  { month: '2026-10', key: 'spotify', amount: 6.83, isPaid: false },
  { month: '2026-10', key: 'googleAi', amount: 23.99, isPaid: true },
  // Novembro 2026
  { month: '2026-11', key: 'internet', amount: 113.9, isPaid: true },
  { month: '2026-11', key: 'academia', amount: 160.0, isPaid: true },
  { month: '2026-11', key: 'telefone', amount: 41.0, isPaid: true },
  { month: '2026-11', key: 'spotify', amount: 6.83, isPaid: false },
  { month: '2026-11', key: 'googleAi', amount: 23.99, isPaid: true },
];

const fixedExpensePayments = fixedPaymentSpecs.map((spec) => ({
  id: detUuid(`fpay:${spec.month}:${spec.key}`),
  fixed_expense_id: FIXED_ID[spec.key],
  month_key: spec.month,
  amount: spec.amount,
  is_paid: spec.isPaid,
  paid_at: spec.isPaid ? `${spec.month}-${pad2(FIXED_DUE_DAY[spec.key])}T12:00:00.000Z` : null,
}));

// -----------------------------------------------------------------------------
// 3. Helper de construção das transações
// -----------------------------------------------------------------------------
const transactions = [];
let seq = 0;

function addTx({ month, dateIso, type, title, amount, categoryName, notes = null, sourceKey }) {
  seq += 1;
  const clamped = clampDateToMonth(dateIso, month);
  let finalNotes = notes;
  if (clamped.clamped) {
    const notePart = `Data original na planilha: ${formatBr(clamped.originalDate)}`;
    finalNotes = finalNotes ? `${finalNotes} · ${notePart}` : notePart;
  }
  transactions.push({
    id: detUuid(`tx:${month}:${sourceKey}:${seq}`),
    title: title.trim(),
    amount: round2(amount),
    type,
    category_id: catId(type, categoryName),
    date: clamped.date,
    is_installment: false,
    installment_group_id: null,
    installment_number: null,
    installment_total: null,
    notes: finalNotes,
    created_at: `${clamped.date}T12:${pad2(seq % 60)}:${pad2((seq * 7) % 60)}.000Z`,
  });
}

function addLegacyExpenses(month, weekStarts, rows) {
  rows.forEach(([weekIdx, dayKey, title, amount, extraNote], i) => {
    const baseSunday = weekStarts[weekIdx - 1];
    const dateIso =
      dayKey === 'end'
        ? `${month}-${pad2(daysInMonth(...month.split('-').map(Number)))}`
        : addDays(baseSunday, DAY_OFFSET[dayKey]);
    addTx({
      month,
      dateIso,
      type: 'expense',
      title,
      amount,
      categoryName: inferExpenseCategory(title),
      notes: extraNote || null,
      sourceKey: `exp:${weekIdx}:${dayKey}:${i}`,
    });
  });
}

function addStandardExpenses(month, weekStarts, rows) {
  rows.forEach(([weekIdx, dayKey, title, categoryName, amount, extraNote], i) => {
    let dateIso;
    if (dayKey === 'end') {
      dateIso = `${month}-${pad2(daysInMonth(...month.split('-').map(Number)))}`;
    } else if (dayKey === 'sem1end') {
      dateIso = addDays(weekStarts[0], 6);
    } else {
      dateIso = addDays(weekStarts[weekIdx - 1], DAY_OFFSET[dayKey]);
    }
    addTx({
      month,
      dateIso,
      type: 'expense',
      title,
      amount,
      categoryName,
      notes: extraNote || null,
      sourceKey: `exp:${weekIdx}:${dayKey}:${i}`,
    });
  });
}

function addIncomes(month, rows) {
  rows.forEach(([dateIso, title, sourceCat, amount, notes], i) => {
    addTx({
      month,
      dateIso,
      type: 'income',
      title,
      amount,
      categoryName: sourceCat,
      notes: notes || null,
      sourceKey: `inc:${sourceCat}:${i}`,
    });
  });
}

// =============================================================================
// ABRIL 2026 (Formato antigo)
// =============================================================================
addLegacyExpenses('2026-04', ['2026-04-05', '2026-04-12', '2026-04-19', '2026-04-26'], [
  // Semana 1 (label com typo "05/05 - 11/04" -> 05/04 - 11/04)
  [1, 'dom', 'Shopee', 20.68],
  [1, 'dom', 'Carona', 70.00],
  [1, 'seg', 'Doce', 4.00],
  [1, 'seg', '.99', 13.20],
  [1, 'seg', 'Mercado', 27.00],
  [1, 'seg', 'Pomada', 34.59],
  [1, 'ter', 'Bolo', 6.00],
  [1, 'ter', 'Bolo', 12.75],
  [1, 'qua', '.99', 14.80],
  [1, 'qua', 'Cantina', 12.50],
  [1, 'qua', 'Mercado', 33.95],
  [1, 'qui', 'Livro', 24.99],
  [1, 'qui', 'Salgado', 10.00],
  [1, 'sex', 'Sorvete', 26.21],
  [1, 'sex', 'Cantina', 11.50],
  [1, 'sex', 'BK', 36.90],
  [1, 'sex', 'Sorvete', 10.00],
  [1, 'sex', 'Uber', 10.23],
  [1, 'sab', 'Cabelo', 40.00],
  [1, 'sab', 'Chocolate', 13.36],
  [1, 'sab', 'Lojas Brasil', 4.98],
  [1, 'sab', 'Mercado', 55.25],
  // Semana 2 (12/04 - 18/04)
  [2, 'dom', 'BK', 7.99],
  [2, 'dom', 'Cinema', 21.00],
  [2, 'dom', 'Americanas', 29.99],
  [2, 'dom', 'Lanche', 7.50],
  [2, 'dom', 'Mercado', 7.50],
  [2, 'ter', 'Cantina', 12.50],
  [2, 'ter', '.99', 4.20],
  [2, 'qua', 'Café + Brownie', 10.50],
  [2, 'qui', '.99', 11.60],
  [2, 'qui', 'BK', 55.70],
  [2, 'qui', 'Monster', 9.46],
  [2, 'qui', '.99', 12.06],
  [2, 'qui', 'Camisa', 59.99],
  [2, 'qui', '.99', 12.06],
  [2, 'sex', 'Mercado', 32.36],
  [2, 'sex', '.99', 13.20],
  [2, 'sab', '.99', 22.90],
  [2, 'sab', 'Padaria', 13.50],
  // Semana 3 (19/04 - 25/04)
  [3, 'dom', 'Pastel', 10.00],
  [3, 'seg', 'Ifood', 41.98],
  [3, 'ter', 'Doce', 4.80],
  [3, 'ter', 'MC', 20.80],
  [3, 'qua', 'Doce', 4.80],
  [3, 'qua', '.99', 16.20],
  [3, 'qua', 'Mercado', 45.82],
  [3, 'qui', 'Salgado', 15.50],
  [3, 'qui', 'Salgado', 8.50],
  [3, 'qui', 'Cookie', 4.00],
  [3, 'qui', 'Empada', 12.00],
  [3, 'sex', 'Mercado', 25.83],
  [3, 'sex', 'Café', 3.50],
  [3, 'sex', 'Salgado', 10.50],
  [3, 'sab', 'Padaria', 17.80],
  [3, 'sab', '.99', 11.24],
  [3, 'sab', 'Mercado', 35.38],
  // Semana 4 (26/04 - 02/05 -> clamped to 2026-04-30)
  [4, 'seg', 'Salgado', 7.50],
  [4, 'seg', 'água', 6.38],
  [4, 'seg', 'Cantina', 10.90],
  [4, 'seg', 'Cookie', 4.00],
  [4, 'ter', '.99', 9.86],
  [4, 'ter', 'Salgado', 10.50],
  [4, 'ter', 'Mercado', 47.64],
  [4, 'qua', 'Chup-chup', 5.00],
  [4, 'qua', 'Cantina', 5.00],
  [4, 'qua', 'Cantina', 8.50],
  [4, 'qua', 'Padaria', 9.80],
  [4, 'qui', 'Cantina', 7.00],
  [4, 'qui', 'McDonalds', 38.50],
  [4, 'qui', 'Alcooteia', 65.45],
  [4, 'sex', 'Carona', 60.00],
  [4, 'sab', 'Passagem', 93.05],
]);

addIncomes('2026-04', [
  ['2026-04-01', 'Mês anterior', 'Mês Anterior', 70.00],
  ['2026-04-05', 'Natália', 'Natália', 500.00],
  ['2026-04-10', 'Tia Rosália', 'Tia Rosália', 300.00],
  ['2026-04-10', 'Mãe', 'Mãe', 540.00, 'Fórmula original: =SUM(100+20+200+20+200)'],
  ['2026-04-15', 'Tia Myriam', 'Tia Myriam', 250.00],
]);

// =============================================================================
// MAIO 2026 (Formato antigo)
// =============================================================================
addLegacyExpenses('2026-05', ['2026-05-03', '2026-05-10', '2026-05-17', '2026-05-24'], [
  // Semana 1 (label com typo "03/05 - 09/50" -> 03/05 - 09/05)
  [1, 'dom', '.99', 15.90],
  [1, 'seg', 'Doce', 3.00],
  [1, 'seg', 'Água', 7.16],
  [1, 'ter', '.99', 10.90],
  [1, 'ter', 'Cantina', 13.50],
  [1, 'ter', 'Padaria', 11.15],
  [1, 'qua', '.99', 13.92],
  [1, 'qua', 'Cantina', 13.50],
  [1, 'qui', 'Corte cabelo', 40.00],
  [1, 'qui', 'Almoço', 30.00],
  [1, 'qui', 'Brownie', 7.50],
  [1, 'qui', '.99', 13.20],
  [1, 'qui', 'Cantina', 12.50],
  [1, 'qui', 'Mercado', 54.96],
  [1, 'sex', 'Cantina', 8.50],
  [1, 'sex', 'Kalunga', 37.10],
  [1, 'sex', 'Digão', 45.90],
  [1, 'sex', 'Casquinha', 3.50],
  [1, 'sex', '.99', 15.10],
  [1, 'sab', 'Mercado', 17.38],
  // Semana 2 (10/05 - 16/05)
  [2, 'dom', 'MC', 39.80],
  [2, 'seg', 'Mercado', 23.57],
  [2, 'ter', 'Cantina', 14.00],
  [2, 'ter', 'Mercado', 23.80],
  [2, 'qua', '.99', 9.86],
  [2, 'qui', 'mate', 6.00],
  [2, 'qui', 'pizza', 45.02],
  [2, 'sex', '.99', 8.90],
  [2, 'sex', 'Mercado', 53.84],
  [2, 'sab', 'Caridade', 10.00],
  [2, 'sab', 'Coca', 8.00],
  // Semana 3 (17/05 - 23/05)
  [3, 'dom', 'Padaria', 15.90],
  [3, 'dom', 'Mercado', 29.06],
  [3, 'seg', '.99', 11.50],
  [3, 'seg', 'Cantina', 3.00],
  [3, 'seg', 'Cantina', 13.50],
  [3, 'ter', '.99', 11.00],
  [3, 'ter', 'Brownie', 10.00],
  [3, 'qua', 'Ifood', 7.95],
  [3, 'qua', 'BK', 41.80],
  [3, 'qui', '.99', 10.35],
  [3, 'qui', 'Cantina', 13.50],
  [3, 'sex', 'Cantina', 19.50],
  [3, 'sex', 'Padaria', 18.13],
  [3, 'sab', '.99', 16.30],
  [3, 'sab', 'Mercado', 31.13],
  [3, 'sab', 'Ifood', 31.68],
  // Semana 4 (24/05 - 30/05)
  [4, 'dom', 'ifood', 40.98],
  [4, 'seg', 'RU', 10.00],
  [4, 'seg', 'Cantina', 13.50],
  [4, 'seg', 'Mercado', 60.76],
  [4, 'ter', 'Cantina', 3.00],
  [4, 'ter', 'Xerox', 1.75],
  [4, 'qua', 'Cantina', 3.50],
  [4, 'qua', '.99', 4.83],
  [4, 'qua', 'Padaria', 7.50],
  [4, 'qui', 'Salgado', 6.50],
  [4, 'qui', 'Monster', 13.96],
  [4, 'qui', 'Cantina', 8.50],
  // Linhas 63–67 (sex, sab + 2 linhas sem descritor)
  [4, 'sex', 'Mercado', 45.94],
  [4, 'sab', 'Padaria', 12.50],
  [4, 'sab', '.99', 9.63],
  [4, 'end', 'Gasto sem descrição', 48.29, 'Linha 66 da planilha de maio sem descritor'],
  [4, 'end', 'Gasto sem descrição', 10.87, 'Linha 67 da planilha de maio sem descritor'],
]);

addIncomes('2026-05', [
  ['2026-05-01', 'Mês anterior', 'Mês Anterior', 4.85],
  ['2026-05-05', 'Natália', 'Natália', 500.00],
  ['2026-05-10', 'Tia Rosália', 'Tia Rosália', 300.00],
  ['2026-05-10', 'Mãe', 'Mãe', 680.02, 'Fórmula original: =SUM(100+25.01+50+105.01+200+200)'],
  ['2026-05-15', 'Tia Myriam', 'Tia Myriam', 250.00],
]);

// =============================================================================
// JUNHO 2026 (Formato antigo)
// =============================================================================
addLegacyExpenses('2026-06', ['2026-05-31', '2026-06-07', '2026-06-14', '2026-06-21'], [
  // Semana 1 (31/05 - 06/06 -> dom clamped to 2026-06-01)
  [1, 'dom', 'Mercado', 44.55],
  [1, 'dom', 'Limão', 3.12],
  [1, 'seg', '.99', 11.34],
  [1, 'seg', 'Cantina', 13.50],
  [1, 'ter', 'Salgado', 9.50],
  [1, 'ter', 'Cabelo', 40.00],
  [1, 'ter', '.99', 16.28],
  [1, 'ter', 'Cantina', 12.50],
  [1, 'ter', 'McDonalds', 35.00],
  [1, 'qua', 'Sorvete', 12.50],
  [1, 'qua', 'Padaria', 15.88],
  [1, 'qua', '.99', 9.66],
  // Semana 2 (07/06 - 13/06)
  [2, 'seg', 'Cantina', 12.00],
  [2, 'seg', 'Mercado', 28.37],
  [2, 'seg', 'Fármacia', 15.00],
  [2, 'qua', 'Padaria', 14.00],
  [2, 'qua', 'Farmácia', 33.99],
  [2, 'qua', 'Mercado', 21.40],
  [2, 'qua', 'Farmácia', 28.60],
  [2, 'qua', 'Carona', 70.00],
  [2, 'qua', '.99', 12.78],
  [2, 'qua', '.99', 19.44],
  [2, 'qui', '.99', 13.38],
  [2, 'qui', "Mcdonald's", 32.90],
  [2, 'qui', 'Kalunga', 3.90],
  [2, 'qui', '.99', 9.30],
  [2, 'sex', '.99', 14.30],
  [2, 'sex', 'Cantina', 7.00],
  [2, 'sab', 'Mercado', 179.62],
  // Semana 3 (14/06 - 20/06)
  [3, 'seg', '.99', 13.50],
  [3, 'seg', 'Ru', 15.00],
  [3, 'ter', 'Uber', 14.19],
  [3, 'ter', 'Brownie', 7.00],
  [3, 'ter', '.99', 8.73],
  [3, 'qua', 'Mercado', 9.58],
  [3, 'qua', 'Alfajor', 5.00],
  [3, 'qui', '.99', 8.90],
  [3, 'qui', 'Brownie', 7.00],
  [3, 'qui', 'Salgado', 13.00],
  [3, 'qui', 'Padaria', 10.00],
  [3, 'sex', 'Uber', 7.42],
  [3, 'sex', 'Cantina', 8.50],
  [3, 'sex', 'Cantina', 4.00],
  [3, 'sex', 'Bebida', 21.00],
  [3, 'sex', 'Bebida', 20.00],
  [3, 'sab', 'Uber', 23.81, 'Valor corrigido da planilha ("23, 81", ignorado na soma original do Excel)'],
  [3, 'sab', 'ifood', 7.95],
  // Semana 4 (21/06 - 27/06)
  [4, 'dom', 'Shein', 64.49],
  [4, 'dom', '.99', 8.70],
  [4, 'dom', 'Corvus', 46.00],
  [4, 'dom', '.99', 8.70],
  [4, 'seg', 'Cinema', 12.50],
  [4, 'seg', 'Americanas', 34.47],
  [4, 'ter', 'Cantina', 7.00],
  [4, 'ter', 'Almoço', 36.97],
  [4, 'qua', '.99', 11.91],
  [4, 'qui', 'Padaria', 22.40],
  [4, 'qui', 'Cantina', 13.50],
  [4, 'sex', '.99', 8.60],
  [4, 'sex', 'Cantina', 12.00],
  [4, 'sex', 'Mercado', 30.00],
  [4, 'sex', 'Ifood', 53.40],
]);

addIncomes('2026-06', [
  ['2026-06-01', 'Mês anterior', 'Mês Anterior', 138.31],
  ['2026-06-10', 'Tia Rosália', 'Tia Rosália', 300.00],
  ['2026-06-10', 'Mãe', 'Mãe', 1195.00, 'Fórmula original: =SUM(200+200+500+95+200)'],
  ['2026-06-15', 'Tia Myriam', 'Tia Myriam', 270.00],
  // Natália está em branco (sem valor) na planilha de junho
]);

// =============================================================================
// JULHO 2026 (Formato antigo)
// =============================================================================
addLegacyExpenses('2026-07', ['2026-06-28', '2026-07-05', '2026-07-12', '2026-07-19', '2026-07-26'], [
  // Semana 1 (28/06 - 04/07)
  [1, 'dom', 'Mercado', 60.94],
  [1, 'ter', '.99', 9.65],
  [1, 'ter', 'Brownie', 7.00],
  [1, 'qua', 'Mercado', 61.50],
  [1, 'qui', '.99', 9.30],
  [1, 'qui', 'Cantina', 10.50],
  [1, 'qui', 'Cantina', 6.00],
  [1, 'sex', '.99', 7.35],
  [1, 'sex', 'Cantina', 8.50],
  [1, 'sex', 'Ifood', 44.98],
  [1, 'sab', 'Mercado', 63.52],
  // Semana 2 (05/07 - 11/07)
  [2, 'dom', 'Cerveja', 12.00],
  [2, 'dom', '.99', 7.21],
  [2, 'seg', 'Mercado', 29.42],
  [2, 'seg', 'Mercado', 29.88],
  [2, 'ter', 'Cantina', 8.50],
  [2, 'ter', '.99', 9.65],
  [2, 'ter', 'Cabelo', 53.00],
  [2, 'ter', '.99', 9.65],
  [2, 'ter', 'Brownie', 7.00],
  [2, 'ter', '.99', 9.30],
  [2, 'ter', 'Ifood', 37.89],
  [2, 'qua', '.99', 9.70],
  [2, 'qua', "Mcdonald's", 19.90],
  [2, 'sab', 'Açaí', 16.00],
  // Semana 3 (12/07 - 18/07)
  [3, 'seg', 'Zé Glamer', 36.76],
  [3, 'ter', '.99', 11.16],
  [3, 'ter', 'RCX', 80.00],
  [3, 'ter', 'Mercado', 52.50],
  [3, 'qua', 'Uber', 11.48],
  [3, 'qua', 'Cantina', 12.00],
  [3, 'qui', '.99', 9.20],
  [3, 'sex', '.99', 9.50],
  [3, 'sab', 'Mercado', 40.89],
  // Semana 4 (19/07 - 25/07)
  [4, 'dom', 'Compra pai', 11.89],
  [4, 'dom', '.99', 10.62],
  [4, 'dom', 'BK', 29.80],
  [4, 'seg', 'Ifood', 7.85],
  [4, 'seg', 'Padaria', 13.25],
  [4, 'seg', 'Pizzaria', 54.90],
  [4, 'ter', 'Camisa Rinobot', 59.90],
  [4, 'qua', 'Academia', 40.00, 'Gasto avulso na planilha de julho'],
  [4, 'qua', 'Açaí', 14.00],
  [4, 'qua', 'Uai Beach', 15.00],
  [4, 'qui', 'Cabelo', 35.00],
  // Semana 5 (26/07 - 01/08 -> clamped to 2026-07-31)
  [5, 'dom', 'Hambúrguer', 40.50],
  [5, 'seg', 'Ifood', 7.39],
  [5, 'ter', 'Pastelaria', 25.00],
  [5, 'qua', 'Mercado', 30.11],
  [5, 'qua', 'Curso', 29.90],
  [5, 'qui', 'Salgado', 9.75],
  [5, 'qui', 'Hambúrguer', 28.50],
  [5, 'sex', 'Carona', 50.00],
  [5, 'sex', '.99', 7.76],
  [5, 'sex', 'Ifood', 40.88],
  [5, 'sex', 'Padaria', 25.00],
  // Linha 60 (sem semana/dia)
  [5, 'end', 'Mercado', 74.40, 'Linha 60 sem data na planilha de julho'],
]);

addIncomes('2026-07', [
  ['2026-07-01', 'Mês anterior', 'Mês Anterior', 282.59, 'Fórmula original: =SUM(150.59+82+50)'],
  ['2026-07-05', 'Natália', 'Natália', 1000.00],
  ['2026-07-10', 'Tia Rosália', 'Tia Rosália', 200.00],
  ['2026-07-10', 'Mãe', 'Mãe', 390.00, 'Fórmula original: =SUM(350+40)'],
  ['2026-07-15', 'Tia Myriam', 'Tia Myriam', 250.00],
]);

// =============================================================================
// AGOSTO 2026 (Formato antigo)
// =============================================================================
addLegacyExpenses('2026-08', ['2026-08-02', '2026-08-09', '2026-08-16', '2026-08-23'], [
  // Semana 1 (02/08 - 08/08)
  [1, 'dom', 'Ifood', 22.99],
  [1, 'dom', 'Disney+', 19.90],
  [1, 'seg', 'Padaria', 10.90],
  [1, 'seg', "Mcdonald's", 34.90],
  [1, 'seg', '.99', 8.07],
  [1, 'ter', 'Casquinha', 6.00],
  [1, 'ter', 'Cantina', 6.00],
  [1, 'ter', '.99', 11.64],
  [1, 'ter', 'Padaria', 23.36],
  [1, 'qua', 'Compra', 14.40],
  [1, 'qua', 'Brownie', 4.00],
  [1, 'qua', '.99', 12.33],
  [1, 'qui', 'Padaria', 13.00],
  [1, 'qui', 'Cantina', 13.00],
  [1, 'qui', "Mcdonald's", 34.90],
  [1, 'sex', 'Mercado', 41.92],
  [1, 'sab', 'Ifood', 34.88],
  // Semana 2 (09/08 - 15/08)
  [2, 'dom', 'Mercado', 61.08],
  [2, 'seg', 'Mercado', 45.46],
  [2, 'seg', '.99', 9.80],
  [2, 'seg', 'Cinema', 48.06],
  [2, 'seg', '.99', 6.79],
  [2, 'qua', 'Mercado', 19.08],
  [2, 'qua', '.99', 11.36, 'Valor corrigido da planilha ("11.36" em texto sem "R$", ignorado na soma original do Excel)'],
  [2, 'qua', '.99', 17.18],
  [2, 'qui', 'Padaria', 11.80],
  [2, 'qui', 'Cantina', 21.00],
  [2, 'sex', '.99', 11.68],
  [2, 'sex', 'Padaria', 19.26],
  [2, 'sab', '.99', 19.03],
  [2, 'sab', 'Janta', 91.85],
  [2, 'sab', '.99', 9.36],
  // Semana 3 (16/08 - 22/08, label "16/08 - 23/08")
  [3, 'dom', 'Mercado', 53.15],
  [3, 'seg', 'Salgado', 17.80],
  [3, 'seg', 'Salgado', 8.50],
  [3, 'seg', 'RU', 10.00],
  [3, 'seg', '.99', 10.88],
  [3, 'seg', 'Padaria', 11.25],
  [3, 'ter', 'Cantina', 6.00],
  [3, 'ter', 'Almoço', 30.99],
  [3, 'qua', 'Mercado', 62.12],
  [3, 'qua', 'Caridade', 5.00],
  [3, 'qua', 'Cantina', 13.50],
  [3, 'qui', 'Ifood', 7.95],
  [3, 'qui', '.99', 9.90],
  [3, 'qui', 'Padaria', 8.00],
  [3, 'sab', '.99', 11.70],
  [3, 'sab', 'Almoço', 30.99],
  [3, 'sab', '.99', 10.62],
  [3, 'sab', 'Mercado', 55.80],
  // Semana 4 (23/08 - 29/08, label "24/08 - 29/08")
  [4, 'dom', 'Ifood', 45.98],
  [4, 'seg', 'Cantina', 14.50],
  [4, 'seg', '.99', 7.08],
  [4, 'ter', 'Uber', 9.91],
  [4, 'ter', 'Almoço', 30.99],
  [4, 'ter', '.99', 16.56],
  [4, 'qua', 'Mercado', 25.99],
  [4, 'qua', '.99', 9.52],
  [4, 'qua', '.99', 9.58],
  [4, 'qui', 'Padaria', 24.96],
  [4, 'qui', 'Mercado', 24.51],
  [4, 'sex', 'Uber', 9.10],
  [4, 'sex', 'RU', 15.00],
  [4, 'sex', 'Cantina', 12.50],
  [4, 'sab', 'Cabelo', 58.00],
  [4, 'sab', 'Mercado', 55.71],
]);

addIncomes('2026-08', [
  ['2026-08-01', 'Mês anterior', 'Mês Anterior', 294.53],
  ['2026-08-05', 'Natália', 'Natália', 900.00],
  ['2026-08-10', 'Tia Rosália', 'Tia Rosália', 300.00],
  ['2026-08-10', 'Mãe', 'Mãe', 100.00],
  ['2026-08-15', 'Tia Myriam', 'Tia Myriam', 250.00],
  ['2026-08-20', 'Outros', 'Outros', 70.00],
]);

// =============================================================================
// SETEMBRO 2026 (Formato padronizado — respeita categorias originais exatas)
// =============================================================================
addStandardExpenses('2026-09', ['2026-08-30', '2026-09-06', '2026-09-13', '2026-09-20', '2026-09-27'], [
  // Semana 1
  [1, 'dom', "McDonald's", 'Alimentação', 32.80],
  [1, 'dom', 'Ifood', 'Alimentação', 26.49],
  [1, 'seg', 'Subway', 'Alimentação', 39.00],
  [1, 'seg', 'Americanas', 'Alimentação', 6.97],
  [1, 'seg', '.99', 'Transporte', 10.15],
  [1, 'ter', 'Padaria', 'Alimentação', 16.50],
  [1, 'qua', '.99', 'Transporte', 10.96],
  [1, 'qua', 'Apostila Lab Química', 'Educação', 17.40],
  [1, 'qua', 'Cantina', 'Alimentação', 8.50],
  [1, 'qua', '.99', 'Transporte', 10.78],
  [1, 'qui', 'Padaria', 'Alimentação', 10.85],
  [1, 'qui', 'Ifood', 'Alimentação', 33.24],
  [1, 'sex', '.99', 'Transporte', 11.76],
  [1, 'sex', 'Cantina', 'Alimentação', 14.50],
  // Linha 19 (sem semana/dia)
  [1, 'sem1end', 'Show Henrique e Juliano', 'Lazer', 231.97, 'Linha 19 sem semana/dia na planilha de setembro'],
  // Semana 2
  [2, 'ter', 'Mercado', 'Alimentação', 36.29],
  [2, 'ter', 'Padaria', 'Alimentação', 12.22],
  [2, 'qua', '.99', 'Transporte', 9.52],
  [2, 'qua', 'Cantina', 'Alimentação', 8.50],
  [2, 'qua', 'Mercado', 'Alimentação', 23.46],
  [2, 'qui', '.99', 'Transporte', 8.10],
  [2, 'sex', 'Mercado', 'Alimentação', 10.46],
  [2, 'sex', 'Padaria', 'Alimentação', 5.00],
  [2, 'sab', 'Almoço', 'Alimentação', 32.99],
  [2, 'sab', '.99', 'Transporte', 12.24],
  [2, 'sab', '.99', 'Transporte', 10.40],
  // Semana 3
  [3, 'dom', 'Mercado', 'Alimentação', 47.54],
  [3, 'seg', '.99', 'Transporte', 9.12],
  [3, 'ter', 'Cantina', 'Alimentação', 14.50],
  [3, 'qua', 'Feira', 'Alimentação', 12.82],
  [3, 'qua', '.99', 'Transporte', 8.32],
  [3, 'qua', 'Cantina', 'Alimentação', 13.50],
  [3, 'qua', 'Ru', 'Alimentação', 15.00],
  [3, 'qui', 'Desodorante', 'Compras', 19.80],
  [3, 'qui', 'Presente Davi', 'Compras', 44.99],
  [3, 'qui', 'Doce', 'Alimentação', 7.00],
  [3, 'qui', 'Mercado', 'Alimentação', 45.42],
  [3, 'sex', '.99', 'Transporte', 8.56],
  [3, 'sex', 'Brownie', 'Alimentação', 7.00],
  [3, 'sex', 'Uber', 'Transporte', 10.99],
  [3, 'sex', 'Padaria', 'Alimentação', 12.08],
  [3, 'sex', 'Ifood', 'Alimentação', 54.71],
  [3, 'sex', 'Crédito mãe', 'Outros', 15.00],
  [3, 'sab', 'Almoço', 'Alimentação', 48.16],
  // Semana 4
  [4, 'dom', 'Padaria', 'Alimentação', 12.48],
  [4, 'dom', 'Almoço', 'Alimentação', 23.99],
  [4, 'seg', 'Melatonina', 'Saúde', 29.99],
  [4, 'ter', 'Uber', 'Transporte', 10.18],
  [4, 'qui', 'Uber', 'Transporte', 10.59],
  [4, 'sex', 'Uber', 'Transporte', 12.56],
  [4, 'sex', 'Cantina', 'Alimentação', 12.50],
  [4, 'sex', 'Mercado', 'Alimentação', 18.94],
  [4, 'sab', 'Mercado', 'Alimentação', 40.92],
  [4, 'sab', 'HNT', 'Alimentação', 47.85],
  [4, 'sab', 'Casquinha', 'Alimentação', 5.50],
  [4, 'sab', '.99', 'Transporte', 8.60],
  // Semana 5
  [5, 'seg', '.99', 'Transporte', 9.90],
  [5, 'seg', 'Sorvete', 'Alimentação', 10.74],
  [5, 'ter', '.99', 'Transporte', 11.10],
  [5, 'qua', 'Uber', 'Transporte', 13.45],
  [5, 'qua', 'Água', 'Alimentação', 2.00],
  [5, 'qua', 'Doce', 'Alimentação', 5.50],
  [5, 'qua', 'Cantina', 'Alimentação', 8.50],
  // Linhas 68–70 (sem descrição/categoria)
  [5, 'end', 'Gasto sem descrição', 'Outros', 7.56, 'Linha 68 da planilha de setembro sem descrição'],
  [5, 'end', 'Gasto sem descrição', 'Outros', 29.90, 'Linha 69 da planilha de setembro sem descrição'],
  [5, 'end', 'Gasto sem descrição', 'Outros', 23.80, 'Linha 70 da planilha de setembro sem descrição'],
]);

addIncomes('2026-09', [
  ['2026-08-31', 'Sobrou', 'Mês Anterior', 160.11],
  ['2026-09-01', 'Acabou o salario sobrou mês', 'Mãe', 250.00],
  ['2026-09-04', 'Irmanzinha querida', 'Natália', 1000.00],
  ['2026-09-08', 'Da carona', 'Mãe', 80.00],
  ['2026-09-10', 'Tia Rosália', 'Tia Rosália', 300.00],
  ['2026-09-15', 'Tia Myriam', 'Tia Myriam', 250.00],
  ['2026-09-17', 'Sobrou da CNH', 'Mãe', 24.20],
]);

// =============================================================================
// OUTUBRO 2026 (Formato padronizado — respeita categorias originais exatas)
// =============================================================================
addStandardExpenses('2026-10', ['2026-10-04', '2026-10-11', '2026-10-18', '2026-10-25'], [
  // Semana 1
  [1, 'dom', 'Pastelaria', 'Alimentação', 14.00],
  [1, 'seg', '.99', 'Transporte', 9.15],
  [1, 'seg', '.99', 'Transporte', 12.30],
  [1, 'seg', 'Cantina', 'Alimentação', 8.50],
  [1, 'seg', '.99', 'Transporte', 14.40],
  [1, 'ter', '.99', 'Transporte', 9.90],
  [1, 'ter', 'Cortar Cabelo', 'Outros', 58.00],
  [1, 'ter', 'Mercado', 'Alimentação', 36.90],
  [1, 'ter', 'Uber', 'Transporte', 9.54],
  [1, 'qua', 'Oculos de proteção', 'Compras', 9.00],
  [1, 'qua', 'Mercado', 'Alimentação', 34.34],
  [1, 'qua', 'Bar', 'Lazer', 28.05],
  [1, 'qua', '.99', 'Transporte', 11.80],
  [1, 'qui', '.99', 'Transporte', 12.30],
  [1, 'qui', 'Salgado', 'Alimentação', 11.00],
  [1, 'qui', 'Café da manhã', 'Alimentação', 5.50],
  [1, 'sex', 'Salgados', 'Alimentação', 18.00],
  [1, 'sex', 'Pizza', 'Alimentação', 8.97],
  [1, 'qui', 'Mercado', 'Alimentação', 42.96],
  [1, 'sab', 'Pastel', 'Alimentação', 15.00],
  [1, 'sab', 'Salgado', 'Alimentação', 9.00],
  [1, 'sab', 'BK', 'Alimentação', 30.21],
  // Semana 2
  [2, 'dom', 'Marmitex', 'Alimentação', 22.50],
  [2, 'dom', 'Doce', 'Alimentação', 14.00],
  [2, 'dom', 'Salgado', 'Alimentação', 9.00],
  [2, 'dom', "Mcdonald's", 'Alimentação', 30.87],
  [2, 'seg', 'Cantina', 'Alimentação', 23.00],
  [2, 'seg', 'Hamburguer', 'Alimentação', 48.00],
  [2, 'ter', 'Almoço', 'Alimentação', 28.00],
  [2, 'ter', 'Graal', 'Alimentação', 31.30],
  [2, 'ter', 'Uber', 'Transporte', 15.15],
  [2, 'qua', '.99', 'Transporte', 9.90],
  [2, 'qua', 'Cantina', 'Alimentação', 8.50],
  [2, 'qui', 'Mercado', 'Alimentação', 66.57],
  [2, 'sex', '.99', 'Transporte', 8.54],
  [2, 'sex', 'Almoço', 'Alimentação', 31.99],
  [2, 'sex', '.99', 'Transporte', 10.99, 'Fórmula original: =SUM(16.49-5.5)'],
  [2, 'sex', 'Fatura', 'Compras', 183.99, 'Linha 42 sem coluna semana na planilha de outubro'],
  [2, 'sab', 'Mercado', 'Alimentação', 19.94],
  [2, 'sab', 'Ifood', 'Alimentação', 34.98],
  // Semana 3
  [3, 'seg', 'Mercado', 'Alimentação', 35.94],
  [3, 'ter', 'Mercado', 'Alimentação', 38.94],
  [3, 'ter', 'Carona', 'Transporte', 60.00],
  [3, 'ter', 'Ifood', 'Alimentação', 53.22],
  [3, 'qua', 'Uber', 'Transporte', 10.45],
  [3, 'qua', "Mcdonald's", 'Alimentação', 32.90],
  [3, 'sab', 'Cerveja', 'Lazer', 13.75],
  // Semana 4
  [4, 'dom', 'Uber', 'Transporte', 17.98],
  [4, 'dom', "Mcdonald's", 'Alimentação', 26.90],
  [4, 'seg', '.99', 'Transporte', 10.96],
  [4, 'ter', 'Almoço', 'Alimentação', 23.99],
  [4, 'ter', 'Padaria', 'Alimentação', 6.75],
  [4, 'qui', 'RU', 'Alimentação', 13.50],
  [4, 'sex', '.99', 'Transporte', 14.26],
  [4, 'sex', 'Queijo', 'Alimentação', 48.01],
  [4, 'sex', 'Pizzaria', 'Alimentação', 8.85],
  [4, 'sex', 'Água', 'Alimentação', 4.00],
  [4, 'sab', 'Spotify', 'Assinaturas', 19.53],
]);

addIncomes('2026-10', [
  ['2026-10-05', 'Natália', 'Natália', 1000.00],
  ['2026-10-04', 'Sobrou', 'Mês Anterior', 285.35],
  ['2026-10-07', 'Mãe', 'Mãe', 200.00],
  ['2026-10-14', 'Tia Myriam', 'Tia Myriam', 250.31],
  ['2026-10-14', 'Tia Rosália', 'Tia Rosália', 300.00],
]);

// =============================================================================
// NOVEMBRO 2026 (Formato padronizado — respeita categorias originais exatas)
// =============================================================================
addStandardExpenses('2026-11', ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22'], [
  // Semana 1
  [1, 'dom', 'Disk Breja', 'Lazer', 14.50],
  [1, 'seg', 'Uber', 'Transporte', 10.36],
  [1, 'seg', 'BK', 'Alimentação', 20.90],
  [1, 'seg', '.99', 'Transporte', 16.70],
  [1, 'ter', 'Xerox', 'Educação', 5.00],
  [1, 'qua', '.99', 'Transporte', 16.93],
  [1, 'qua', 'Mercado', 'Alimentação', 25.67],
  [1, 'qui', 'Camisa Rinobot', 'Compras', 29.95],
  [1, 'qui', 'Mercado', 'Alimentação', 33.98],
  [1, 'sab', 'Corte de cabelo', 'Outros', 58.00],
  [1, 'sab', 'Mercado', 'Alimentação', 28.16],
  [1, 'sab', 'Capa de chuva', 'Lazer', 10.00],
  [1, 'sab', 'Uber', 'Transporte', 17.03],
  [1, 'sab', 'Copo', 'Lazer', 25.00],
  [1, 'sab', 'Espetando', 'Alimentação', 16.00],
  [1, 'sab', 'Halls', 'Lazer', 10.00],
  [1, 'sab', 'Uber', 'Transporte', 16.25],
  // Semana 2
  [2, 'dom', '.99', 'Transporte', 29.20],
  [2, 'seg', '.99', 'Transporte', 8.02],
  [2, 'seg', 'Mercado', 'Alimentação', 11.96],
  [2, 'seg', 'Mercado', 'Alimentação', 47.16, 'Fórmula original: =SUM(51.16-4)'],
  [2, 'ter', '.99', 'Transporte', 13.00],
  [2, 'ter', 'Salgado', 'Alimentação', 8.50],
  [2, 'qua', 'Fone', 'Compras', 79.00],
  [2, 'qui', 'Café', 'Alimentação', 7.50],
  [2, 'qui', 'Uber', 'Transporte', 10.75],
  [2, 'qui', 'Mouse', 'Compras', 118.25],
  [2, 'qui', 'Mercado', 'Alimentação', 45.12],
  [2, 'sex', 'Sorvete', 'Alimentação', 17.80],
  [2, 'sab', 'Café da manhã', 'Alimentação', 17.40],
  [2, 'sab', 'Uber', 'Transporte', 11.01],
  [2, 'sab', 'Mercado', 'Alimentação', 28.10],
  [2, 'sab', 'Fatura cartão', 'Compras', 112.72],
  // Semana 3
  [3, 'seg', 'Uber', 'Transporte', 9.69],
  [3, 'seg', 'Cantina', 'Alimentação', 8.50],
  [3, 'ter', 'Uber', 'Transporte', 8.93],
  [3, 'ter', 'Cantina', 'Alimentação', 8.50],
  [3, 'qua', '.99', 'Transporte', 8.46],
  [3, 'qua', 'Ifood', 'Alimentação', 46.02],
  [3, 'qui', '.99', 'Transporte', 11.79],
  [3, 'qui', 'KFC', 'Alimentação', 34.90],
  [3, 'qui', 'Roupa', 'Compras', 89.90],
  [3, 'qui', 'BK', 'Alimentação', 16.90],
  [3, 'qui', 'Agua', 'Alimentação', 3.49],
  [3, 'sab', 'Presente Isabella', 'Compras', 78.90],
  [3, 'sab', 'Gasolina', 'Outros', 20.00],
  // Semana 4
  [4, 'dom', 'Energético', 'Alimentação', 15.00],
  [4, 'dom', 'Água', 'Alimentação', 4.00],
  [4, 'seg', 'Uber', 'Transporte', 13.56],
  [4, 'seg', 'Ifood', 'Alimentação', 20.89],
  [4, 'seg', 'Pepsi', 'Alimentação', 5.50],
  [4, 'seg', 'Amazon', 'Compras', 58.98],
  [4, 'seg', '.99', 'Alimentação', 13.68],
  [4, 'ter', 'Café da manhã', 'Alimentação', 19.50],
  [4, 'ter', 'Supermercado', 'Alimentação', 27.96],
  [4, 'qua', 'Sorvete', 'Alimentação', 16.99],
  [4, 'qua', 'Cantina', 'Alimentação', 4.50],
  [4, 'qua', 'Cantina', 'Alimentação', 8.50],
  [4, 'qui', 'Almoço', 'Alimentação', 74.82],
  [4, 'qui', 'Uber', 'Transporte', 9.71],
  [4, 'sex', "Mcdonald's", 'Alimentação', 15.00],
  [4, 'sab', '.99', 'Transporte', 11.52],
  [4, 'sab', 'Mercado', 'Alimentação', 11.35],
]);

addIncomes('2026-11', [
  ['2026-11-01', 'Mês Anterior', 'Mês Anterior', 125.09],
  ['2026-11-05', 'Mãe', 'Mãe', 465.00],
  ['2026-11-05', 'Mãe', 'Mãe', 200.00],
  ['2026-11-10', 'Tia Rosália', 'Tia Rosália', 300.00],
  ['2026-11-10', 'Natália', 'Natália', 1000.00],
  ['2026-11-15', 'Tia Myriam', 'Tia Myriam', 250.00],
]);

// =============================================================================
// 4. Validação matemática centavo a centavo contra as 8 planilhas
// =============================================================================
const EXPECTED = [
  { month: '2026-04', income: 1660.00, eventual: 1514.63, fixedPaid: 124.53, fixedPending: 160.00 },
  { month: '2026-05', income: 1734.87, eventual: 1203.77, fixedPaid: 314.60, fixedPending: 0.00 },
  // Junho: 1291.22 na soma original do Excel + 23.81 (Uber texto "23, 81") = 1315.03
  { month: '2026-06', income: 1903.31, eventual: 1315.03, fixedPaid: 307.83, fixedPending: 0.00 },
  { month: '2026-07', income: 2122.59, eventual: 1473.23, fixedPaid: 307.83, fixedPending: 0.00 },
  // Agosto: 1437.66 na soma original do Excel + 11.36 (.99 texto "11.36" sem R$) = 1449.02
  { month: '2026-08', income: 1914.53, eventual: 1449.02, fixedPaid: 307.83, fixedPending: 0.00 },
  { month: '2026-09', income: 2064.31, eventual: 1402.11, fixedPaid: 301.00, fixedPending: 30.82 },
  { month: '2026-10', income: 2035.66, eventual: 1445.97, fixedPaid: 338.89, fixedPending: 6.83 },
  { month: '2026-11', income: 2340.09, eventual: 1597.36, fixedPaid: 338.89, fixedPending: 6.83 },
];

console.log('Conferência mês a mês (valores em R$):');
console.log('Mês      | Entradas  | Eventuais | Fixo Pago | Fixo Pend | Saldo Total');
console.log('---------+-----------+-----------+-----------+-----------+------------');

for (const exp of EXPECTED) {
  const mTx = transactions.filter((t) => t.date.startsWith(exp.month));
  const income = round2(
    mTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const eventual = round2(
    mTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );
  const mFix = fixedExpensePayments.filter((p) => p.month_key === exp.month);
  const fixedPaid = round2(
    mFix.filter((p) => p.is_paid).reduce((s, p) => s + p.amount, 0)
  );
  const fixedPending = round2(
    mFix.filter((p) => !p.is_paid).reduce((s, p) => s + p.amount, 0)
  );

  assert.equal(income, exp.income, `${exp.month} income mismatch: got ${income}, expected ${exp.income}`);
  assert.equal(eventual, exp.eventual, `${exp.month} eventual mismatch: got ${eventual}, expected ${exp.eventual}`);
  assert.equal(fixedPaid, exp.fixedPaid, `${exp.month} fixedPaid mismatch: got ${fixedPaid}, expected ${exp.fixedPaid}`);
  assert.equal(fixedPending, exp.fixedPending, `${exp.month} fixedPending mismatch: got ${fixedPending}, expected ${exp.fixedPending}`);

  const balanceTotal = round2(income - eventual - fixedPaid - fixedPending);
  console.log(
    `${exp.month}  | ${income.toFixed(2).padStart(9)} | ${eventual.toFixed(2).padStart(9)} | ${fixedPaid.toFixed(2).padStart(9)} | ${fixedPending.toFixed(2).padStart(9)} | ${balanceTotal.toFixed(2).padStart(10)}`
  );
}

// Garantir ordenação cronológica decrescente (mais recentes primeiro)
transactions.sort((a, b) => {
  if (a.date !== b.date) return b.date.localeCompare(a.date);
  return b.created_at.localeCompare(a.created_at);
});

// =============================================================================
// 5. Gravação atômica em data/financeiro.json
// =============================================================================
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const finalDb = {
  categories,
  transactions,
  fixedExpenses,
  fixedExpensePayments,
};

const tmpFile = `${DATA_FILE}.tmp`;
fs.writeFileSync(tmpFile, JSON.stringify(finalDb, null, 2), 'utf8');
fs.renameSync(tmpFile, DATA_FILE);

// =============================================================================
// 6. Geração de supabase/import-seed.sql (idempotente para uso futuro)
// =============================================================================
function sqlText(val) {
  if (val === null || val === undefined) return 'null';
  return `'${String(val).replace(/'/g, "''")}'`;
}

const sqlLines = [
  '-- =============================================================================',
  '-- Seed de importação das planilhas (Abril a Novembro/2026)',
  '-- Execute APÓS rodar supabase/schema.sql no SQL Editor do Supabase.',
  '-- Script idempotente (ON CONFLICT DO NOTHING).',
  '-- =============================================================================',
  '',
  '-- 1. Categorias',
  'insert into public.categories (id, name, type, icon, is_archived, created_at) values',
  categories
    .map(
      (c, i) =>
        `  (${sqlText(c.id)}, ${sqlText(c.name)}, ${sqlText(c.type)}, ${sqlText(c.icon)}, ${c.is_archived}, ${sqlText(c.created_at)})${i === categories.length - 1 ? '' : ','}`
    )
    .join('\n'),
  'on conflict (name, type) do nothing;',
  '',
  '-- 2. Gastos Fixos',
  'insert into public.fixed_expenses (id, title, default_amount, category_id, due_day, is_active, created_at) values',
  fixedExpenses
    .map(
      (f, i) =>
        `  (${sqlText(f.id)}, ${sqlText(f.title)}, ${f.default_amount.toFixed(2)}, (select id from public.categories where name = ${sqlText(categories.find((c) => c.id === f.category_id).name)} and type = 'expense' limit 1), ${f.due_day}, ${f.is_active}, ${sqlText(f.created_at)})${i === fixedExpenses.length - 1 ? '' : ','}`
    )
    .join('\n'),
  'on conflict (id) do nothing;',
  '',
  '-- 3. Pagamentos mensais de gastos fixos',
  'insert into public.fixed_expense_payments (id, fixed_expense_id, month_key, amount, is_paid, paid_at) values',
  fixedExpensePayments
    .map(
      (p, i) =>
        `  (${sqlText(p.id)}, ${sqlText(p.fixed_expense_id)}, ${sqlText(p.month_key)}, ${p.amount.toFixed(2)}, ${p.is_paid}, ${sqlText(p.paid_at)})${i === fixedExpensePayments.length - 1 ? '' : ','}`
    )
    .join('\n'),
  'on conflict (fixed_expense_id, month_key) do nothing;',
  '',
  '-- 4. Transações (entradas + gastos eventuais)',
  'insert into public.transactions (id, title, amount, type, category_id, date, is_installment, installment_group_id, installment_number, installment_total, notes, created_at) values',
  transactions
    .map((t, i) => {
      const cat = categories.find((c) => c.id === t.category_id);
      return `  (${sqlText(t.id)}, ${sqlText(t.title)}, ${t.amount.toFixed(2)}, ${sqlText(t.type)}, (select id from public.categories where name = ${sqlText(cat.name)} and type = ${sqlText(cat.type)} limit 1), ${sqlText(t.date)}, false, null, null, null, ${sqlText(t.notes)}, ${sqlText(t.created_at)})${i === transactions.length - 1 ? '' : ','}`;
    })
    .join('\n'),
  'on conflict (id) do nothing;',
  '',
];

fs.writeFileSync(SQL_SEED_FILE, sqlLines.join('\n'), 'utf8');

console.log('');
console.log('IMPORTAÇÃO CONCLUÍDA COM 100% DE EXATIDÃO!');
console.log(`  Categorias:            ${categories.length}`);
console.log(`  Gastos fixos:          ${fixedExpenses.length}`);
console.log(`  Pagamentos fixos:      ${fixedExpensePayments.length}`);
console.log(`  Transações totais:     ${transactions.length}`);
console.log(`    - Entradas:          ${transactions.filter((t) => t.type === 'income').length}`);
console.log(`    - Gastos eventuais:  ${transactions.filter((t) => t.type === 'expense').length}`);
console.log(`  Salvo em:              ${DATA_FILE}`);
console.log(`  Seed SQL gerado em:    ${SQL_SEED_FILE}`);
