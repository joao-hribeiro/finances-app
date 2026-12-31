import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  addClassifierRule,
  classifyTransactionsBatch,
  cleanTransactionTitle,
  loadClassifierRules,
  normalizeText,
} from './classifier.mjs';
import {
  authenticate,
  clearAuthCache,
  getItem,
  listAccounts,
  listInvestments,
  listInvestmentTransactions,
  listTransactions,
} from './pluggy-client.mjs';

const CONFIG_FILENAME = 'pluggy-config.json';
const DEFAULT_AUTO_SYNC_MINUTES = 360;
const DEFAULT_SYNC_DAYS = 90;
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

const BILL_PAYMENT_PATTERNS = [
  'pagamento de fatura',
  'pagamento da fatura',
  'pagamento recebido',
  'pagto fatura',
  'fatura cartao',
  'pagamento cartao',
  'pagamento efetuado fatura',
  'pag fatura',
];

const INVESTMENT_REDEMPTION_PATTERNS = [
  'resgate rdb',
  'resgate dinheiro guardado',
  'resgate caixinha',
  'resgate cdb',
  'resgate lci',
  'resgate lca',
  'resgate tesouro',
  'resgate fundo',
  'resgate investimento',
  'resgate aplicacao',
  'resgate',
  'venda de cota',
  'venda acoes',
  'venda de acoes',
];

const INVESTMENT_CONTRIBUTION_PATTERNS = [
  'aplicacao rdb',
  'guardar dinheiro',
  'dinheiro guardado',
  'caixinha',
  'aplicacao cdb',
  'aplicacao lci',
  'aplicacao lca',
  'aplicacao fundo',
  'aplicacao financeira',
  'aplicacao tesouro',
  'aporte',
  'investimento',
  'investimentos',
  'tesouro direto',
  'tesouro selic',
  'tesouro ipca',
  'tesouro prefixado',
  'compra de fii',
  'compra de acoes',
  'compra de cota',
  'nuinvest',
  'rico investimentos',
  'xp investimentos',
  'btg pactual',
  'clear corretora',
  'orama',
  'avenue',
  'modalmais',
  'easynvest',
];

const INVESTMENT_TOKEN_REGEX = /\b(rdb|cdb|lci|lca|fii|fiis|cri|cra|debenture|debentures)\b/;

const INVESTMENT_CATEGORY_PATTERNS = [
  'investment',
  'investments',
  'investimento',
  'investimentos',
  'aplicacao',
  'aplicacoes',
];

function extractPluggyExternalIdFromNotes(notes) {
  if (typeof notes !== 'string') return null;
  const match = notes.match(/\[(pluggy(?:-inv-tx|-inv-init|-inv)?:[^\]]+)\]/);
  return match ? match[1] : null;
}

function mapPluggyInvestmentCategory(pluggyInv) {
  const type = String(pluggyInv?.type || '').toUpperCase();
  const subtype = String(pluggyInv?.subtype || '').toUpperCase();
  const nameLower = stripAccentsLower(`${pluggyInv?.name || ''} ${pluggyInv?.code || ''}`);

  if (
    subtype.includes('REAL_ESTATE') ||
    subtype.includes('FII') ||
    /\b(fii|fiis|fundo imobiliario)\b/.test(nameLower)
  ) {
    return 'real_estate';
  }
  if (
    subtype.includes('CRYPTO') ||
    /\b(cripto|crypto|bitcoin|btc|ethereum|eth)\b/.test(nameLower)
  ) {
    return 'crypto';
  }
  if (
    type === 'SECURITY' ||
    subtype.includes('PENSION') ||
    subtype.includes('RETIREMENT') ||
    subtype.includes('PGBL') ||
    subtype.includes('VGBL')
  ) {
    return 'pension';
  }
  if (
    type === 'FIXED_INCOME' ||
    type === 'COE' ||
    ['CDB', 'RDB', 'LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURES', 'TREASURY', 'TESOURO', 'SAVINGS', 'LC'].some(
      (k) => subtype.includes(k)
    )
  ) {
    return 'fixed_income';
  }
  if (
    type === 'EQUITY' ||
    type === 'ETF' ||
    ['STOCK', 'BDR', 'ETF', 'DERIVATIVES', 'OPTION'].some((k) => subtype.includes(k))
  ) {
    return 'stocks';
  }
  if (type === 'MUTUAL_FUND' || subtype.includes('FUND')) {
    return 'funds';
  }
  return 'other';
}

function formatPluggyInvestmentAssetName(pluggyInv) {
  const rawName = String(pluggyInv?.name || '').trim();
  const code = String(pluggyInv?.code || '').trim();
  if (code && rawName) {
    if (rawName.toUpperCase().includes(code.toUpperCase())) return rawName;
    if (code.length <= 10) return `${code} - ${rawName}`;
  }
  return rawName || code || 'Investimento';
}

function buildPluggyInvestmentAssetNotes(pluggyInv) {
  const parts = [];
  if (pluggyInv.rate !== null && pluggyInv.rate !== undefined) {
    const rateLabel = pluggyInv.rateType
      ? `${pluggyInv.rate}% ${pluggyInv.rateType}`
      : `${pluggyInv.rate}%`;
    parts.push(rateLabel);
  }
  if (pluggyInv.dueDate) {
    parts.push(`Venc. ${pluggyInv.dueDate}`);
  }
  parts.push(`[pluggy-inv:${pluggyInv.id}]`);
  return parts.join(' · ');
}

function classifyInvestmentMovement(combinedNorm, rawCombinedLower, pluggyCategory, txType) {
  const catLower = stripAccentsLower(pluggyCategory);
  const matchesRedemptionText = INVESTMENT_REDEMPTION_PATTERNS.some(
    (p) => combinedNorm.includes(p) || rawCombinedLower.includes(p)
  );
  const matchesContributionText =
    INVESTMENT_CONTRIBUTION_PATTERNS.some(
      (p) => combinedNorm.includes(p) || rawCombinedLower.includes(p)
    ) ||
    INVESTMENT_TOKEN_REGEX.test(combinedNorm) ||
    INVESTMENT_TOKEN_REGEX.test(rawCombinedLower);
  const matchesCategory = Boolean(
    catLower && INVESTMENT_CATEGORY_PATTERNS.some((p) => catLower.includes(p))
  );

  if (!matchesRedemptionText && !matchesContributionText && !matchesCategory) {
    return null;
  }

  let movementType = txType === 'income' ? 'redemption' : 'contribution';
  if (matchesRedemptionText && !combinedNorm.includes('aplicacao')) {
    movementType = 'redemption';
  }

  const haystack = `${combinedNorm} ${rawCombinedLower}`;
  let category = 'fixed_income';
  let assetName = 'Aplicações';

  if (/\b(fii|fiis|fundo imobiliario)\b/.test(haystack)) {
    category = 'real_estate';
    assetName = 'FIIs';
  } else if (/\b(acao|acoes|etf|bdr|bolsa|clear corretora)\b/.test(haystack)) {
    category = 'stocks';
    assetName = 'Ações';
  } else if (/\b(cripto|crypto|bitcoin|btc|ethereum|eth)\b/.test(haystack)) {
    category = 'crypto';
    assetName = 'Criptomoedas';
  } else if (/\b(previdencia|pgbl|vgbl)\b/.test(haystack)) {
    category = 'pension';
    assetName = 'Previdência';
  } else if (/\b(tesouro direto|tesouro selic|tesouro ipca|tesouro prefixado|tesouro)\b/.test(haystack)) {
    category = 'fixed_income';
    assetName = 'Tesouro Direto';
  } else if (/\b(caixinha|rdb|dinheiro guardado|guardar dinheiro)\b/.test(haystack)) {
    category = 'fixed_income';
    assetName = 'Caixinha / RDB';
  } else if (/\b(cdb)\b/.test(haystack)) {
    category = 'fixed_income';
    assetName = 'CDB';
  } else if (/\b(lci|lca)\b/.test(haystack)) {
    category = 'fixed_income';
    assetName = 'LCI / LCA';
  } else if (/\b(fundo|multimercado)\b/.test(haystack)) {
    category = 'funds';
    assetName = 'Fundos';
  } else if (matchesCategory && !matchesContributionText && !matchesRedemptionText) {
    category = 'other';
    assetName = 'Investimentos';
  }

  return { movementType, category, assetName };
}

const INTERNAL_TRANSFER_PATTERNS = [
  'transferencia entre contas proprias',
  'mesma titularidade',
  'conta propria',
  'entre minhas contas',
  'transferencia interna',
];

const INTERNAL_TRANSFER_CATEGORY_PATTERNS = [
  'same person transfer',
  'internal transfer',
  'transferencia mesma titularidade',
  'transferencia entre contas proprias',
  'transferencia interna',
];

const TRANSFER_HINT_PATTERNS = [
  'transferencia',
  'transfer',
  'pix',
  'ted',
  'doc',
  'deposito',
  'enviada',
  'enviado',
  'recebida',
  'recebido',
];

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function getConfigPath(dataDir) {
  return path.join(dataDir, CONFIG_FILENAME);
}

function readRawConfigFile(dataDir) {
  const filePath = getConfigPath(dataDir);
  if (!fs.existsSync(filePath)) return {};
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeRawConfigFile(dataDir, obj) {
  ensureDir(dataDir);
  const filePath = getConfigPath(dataDir);
  const tmpFile = `${filePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmpFile, filePath);
}

function deterministicUuid(key) {
  const hash = crypto.createHash('sha256').update(String(key)).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function formatDateIso(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function maskSecret(value) {
  const str = String(value || '').trim();
  if (!str) return null;
  if (str.length <= 4) return '••••';
  return `••••${str.slice(-4)}`;
}

function parsePositiveInt(val, fallback, min, max) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

function nonEmpty(val) {
  if (typeof val !== 'string') return '';
  return val.trim();
}

function parseItemIds(raw) {
  if (!raw) return [];
  const source = Array.isArray(raw) ? raw.join(',') : String(raw);
  const seen = new Set();
  const out = [];
  for (const part of source.split(/[\s,;]+/)) {
    const clean = part.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function maskItemIds(raw) {
  const ids = parseItemIds(raw);
  if (ids.length === 0) return null;
  if (ids.length === 1) return maskSecret(ids[0]);
  return `${ids.length} itens (${ids.map((id) => maskSecret(id)).join(', ')})`;
}

export function loadPluggyConfig(dataDir) {
  const file = readRawConfigFile(dataDir);

  const fileClientId = nonEmpty(file.clientId);
  const fileClientSecret = nonEmpty(file.clientSecret);
  const fileItemId = nonEmpty(file.itemId);
  const fileGeminiKey = nonEmpty(file.geminiApiKey);

  const envClientId = nonEmpty(process.env.PLUGGY_CLIENT_ID);
  const envClientSecret = nonEmpty(process.env.PLUGGY_CLIENT_SECRET);
  const envItemId = nonEmpty(process.env.PLUGGY_ITEM_ID);
  const envGeminiKey = nonEmpty(process.env.GEMINI_API_KEY);

  const clientId = fileClientId || envClientId;
  const clientSecret = fileClientSecret || envClientSecret;
  const itemId = fileItemId || envItemId;
  const geminiApiKey = fileGeminiKey || envGeminiKey;

  const usedFile = Boolean(fileClientId || fileClientSecret || fileItemId);
  const usedEnv = Boolean(
    (!fileClientId && envClientId) ||
    (!fileClientSecret && envClientSecret) ||
    (!fileItemId && envItemId)
  );

  let configSource = 'none';
  if (usedFile && usedEnv) configSource = 'mixed';
  else if (usedFile) configSource = 'file';
  else if (usedEnv) configSource = 'env';

  const autoSyncRaw =
    file.autoSyncMinutes !== undefined
      ? file.autoSyncMinutes
      : process.env.PLUGGY_AUTO_SYNC_MINUTES;
  const autoSyncNum = Number(autoSyncRaw);
  const autoSyncMinutes = Number.isFinite(autoSyncNum) && autoSyncNum >= 0
    ? Math.min(Math.round(autoSyncNum), 10080)
    : DEFAULT_AUTO_SYNC_MINUTES;

  const syncDaysRaw =
    file.syncDays !== undefined ? file.syncDays : process.env.PLUGGY_SYNC_DAYS;
  const syncDays = parsePositiveInt(syncDaysRaw, DEFAULT_SYNC_DAYS, 1, 365);

  const geminiModel =
    nonEmpty(file.geminiModel) ||
    nonEmpty(process.env.GEMINI_MODEL) ||
    DEFAULT_GEMINI_MODEL;

  const itemIds = parseItemIds(itemId);

  return {
    clientId,
    clientSecret,
    itemId: itemIds.join(', '),
    itemIds,
    geminiApiKey,
    geminiModel,
    configSource,
    configured: Boolean(clientId && clientSecret && itemIds.length > 0),
    autoSyncMinutes,
    syncDays,
    ignoreCreditCardPayments:
      file.ignoreCreditCardPayments !== undefined
        ? Boolean(file.ignoreCreditCardPayments)
        : true,
    ignoreInternalTransfers:
      file.ignoreInternalTransfers !== undefined
        ? Boolean(file.ignoreInternalTransfers)
        : true,
    selectedAccountIds: Array.isArray(file.selectedAccountIds)
      ? file.selectedAccountIds.map(String).filter(Boolean)
      : [],
    accounts: Array.isArray(file.accounts) ? file.accounts : [],
    lastSyncAt: typeof file.lastSyncAt === 'string' ? file.lastSyncAt : null,
    lastSyncSummary: file.lastSyncSummary && typeof file.lastSyncSummary === 'object'
      ? file.lastSyncSummary
      : null,
    lastError: typeof file.lastError === 'string' ? file.lastError : null,
  };
}

export function savePluggyConfig(dataDir, patch = {}) {
  const current = readRawConfigFile(dataDir);
  const next = { ...current };

  if (patch.clientId !== undefined) {
    next.clientId = String(patch.clientId).trim();
  }
  if (patch.clearClientSecret === true) {
    next.clientSecret = '';
  } else if (patch.clientSecret !== undefined && String(patch.clientSecret).trim() !== '') {
    next.clientSecret = String(patch.clientSecret).trim();
  }
  if (patch.itemId !== undefined) {
    next.itemId = String(patch.itemId).trim();
  }
  if (patch.clearGeminiApiKey === true) {
    next.geminiApiKey = '';
  } else if (patch.geminiApiKey !== undefined && String(patch.geminiApiKey).trim() !== '') {
    next.geminiApiKey = String(patch.geminiApiKey).trim();
  }
  if (patch.geminiModel !== undefined && String(patch.geminiModel).trim() !== '') {
    next.geminiModel = String(patch.geminiModel).trim();
  }
  if (patch.autoSyncMinutes !== undefined) {
    const val = Number(patch.autoSyncMinutes);
    if (Number.isFinite(val)) {
      next.autoSyncMinutes = Math.max(0, Math.min(10080, Math.round(val)));
    }
  }
  if (patch.syncDays !== undefined) {
    next.syncDays = parsePositiveInt(patch.syncDays, DEFAULT_SYNC_DAYS, 1, 365);
  }
  if (patch.ignoreCreditCardPayments !== undefined) {
    next.ignoreCreditCardPayments = Boolean(patch.ignoreCreditCardPayments);
  }
  if (patch.ignoreInternalTransfers !== undefined) {
    next.ignoreInternalTransfers = Boolean(patch.ignoreInternalTransfers);
  }
  if (Array.isArray(patch.selectedAccountIds)) {
    next.selectedAccountIds = patch.selectedAccountIds.map(String).filter(Boolean);
  }

  writeRawConfigFile(dataDir, next);
  clearAuthCache();
  return loadPluggyConfig(dataDir);
}

function updateConfigMeta(dataDir, metaPatch) {
  const current = readRawConfigFile(dataDir);
  writeRawConfigFile(dataDir, { ...current, ...metaPatch });
}

export function getSafePluggyStatus(dataDir, runtimeState = {}) {
  const cfg = loadPluggyConfig(dataDir);
  return {
    configured: cfg.configured,
    configSource: cfg.configSource,
    hasClientId: Boolean(cfg.clientId),
    hasClientSecret: Boolean(cfg.clientSecret),
    hasItemId: cfg.itemIds.length > 0,
    hasGeminiKey: Boolean(cfg.geminiApiKey),
    clientIdHint: maskSecret(cfg.clientId),
    clientSecretHint: maskSecret(cfg.clientSecret),
    itemIdHint: maskItemIds(cfg.itemIds),
    geminiKeyHint: maskSecret(cfg.geminiApiKey),
    geminiModel: cfg.geminiModel,
    autoSyncMinutes: cfg.autoSyncMinutes,
    syncDays: cfg.syncDays,
    ignoreCreditCardPayments: cfg.ignoreCreditCardPayments,
    ignoreInternalTransfers: cfg.ignoreInternalTransfers,
    selectedAccountIds: cfg.selectedAccountIds,
    accounts: cfg.accounts,
    lastSyncAt: cfg.lastSyncAt,
    lastSyncSummary: cfg.lastSyncSummary,
    lastError: cfg.lastError,
    syncInProgress: Boolean(runtimeState.syncInProgress),
  };
}

function extractPayerName(rawTx) {
  const pd = rawTx?.paymentData;
  if (!pd || typeof pd !== 'object') return '';
  return (
    pd.payer?.name ||
    pd.receiver?.name ||
    pd.payerName ||
    ''
  );
}

function stripAccentsLower(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extractFullDocumentDigits(rawValue) {
  if (typeof rawValue !== 'string') return '';
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.includes('*')) return '';
  const digits = trimmed.replace(/\D/g, '');
  return digits.length === 11 || digits.length === 14 ? digits : '';
}

function extractCounterpartyDocs(rawTx) {
  const pd = rawTx?.paymentData;
  if (!pd || typeof pd !== 'object') {
    return { payerDoc: '', receiverDoc: '', hasPaymentData: false };
  }
  const payerDoc = extractFullDocumentDigits(pd.payer?.documentNumber?.value);
  const receiverDoc = extractFullDocumentDigits(pd.receiver?.documentNumber?.value);
  return { payerDoc, receiverDoc, hasPaymentData: true };
}

function isBillPayment(normText) {
  return BILL_PAYMENT_PATTERNS.some((p) => normText.includes(p));
}

function isInternalTransfer(normText, rawCategory = '') {
  if (INTERNAL_TRANSFER_PATTERNS.some((p) => normText.includes(p))) return true;
  const catLower = stripAccentsLower(rawCategory);
  if (catLower && INTERNAL_TRANSFER_CATEGORY_PATTERNS.some((p) => catLower.includes(p))) {
    return true;
  }
  return false;
}

function isSameOwnerByDocument({ type, payerDoc, receiverDoc }, ownTaxNumbers) {
  if (payerDoc && receiverDoc && payerDoc === receiverDoc) return true;
  if (ownTaxNumbers.size === 0) return false;
  if (type === 'expense' && receiverDoc && ownTaxNumbers.has(receiverDoc)) return true;
  if (type === 'income' && payerDoc && ownTaxNumbers.has(payerDoc)) return true;
  return false;
}

function isTransferLikeCandidate(candidate) {
  if (candidate.hasPaymentData) return true;
  const catLower = stripAccentsLower(candidate.pluggyCategory);
  if (catLower.includes('transfer')) return true;
  const rawLower = stripAccentsLower(candidate.rawDescription);
  return TRANSFER_HINT_PATTERNS.some((p) => rawLower.includes(p));
}

function dateDiffDays(aIso, bIso) {
  const aMs = Date.parse(`${aIso}T00:00:00Z`);
  const bMs = Date.parse(`${bIso}T00:00:00Z`);
  if (Number.isNaN(aMs) || Number.isNaN(bMs)) return Infinity;
  return Math.abs(Math.round((aMs - bMs) / (24 * 60 * 60 * 1000)));
}

function findInternalTransferPairExternalIds(pool) {
  const paired = new Set();
  const bankItems = pool.filter((c) => c.accountType !== 'CREDIT');
  const expenses = bankItems.filter((c) => c.type === 'expense');
  const incomes = bankItems.filter((c) => c.type === 'income');

  const potentialPairs = [];
  for (let ei = 0; ei < expenses.length; ei += 1) {
    const exp = expenses[ei];
    if (!isTransferLikeCandidate(exp)) continue;
    for (let ii = 0; ii < incomes.length; ii += 1) {
      const inc = incomes[ii];
      if (exp.accountId === inc.accountId) continue;
      if (exp.amount !== inc.amount) continue;
      if (!isTransferLikeCandidate(inc)) continue;
      const diff = dateDiffDays(exp.date, inc.date);
      if (diff <= 1) {
        potentialPairs.push({ ei, ii, diff });
      }
    }
  }

  potentialPairs.sort((a, b) => a.diff - b.diff);
  const usedExp = new Set();
  const usedInc = new Set();
  for (const pair of potentialPairs) {
    if (usedExp.has(pair.ei) || usedInc.has(pair.ii)) continue;
    usedExp.add(pair.ei);
    usedInc.add(pair.ii);
    paired.add(expenses[pair.ei].externalId);
    paired.add(incomes[pair.ii].externalId);
  }
  return paired;
}

function formatAutoSourceLabel(source) {
  switch (source) {
    case 'rule':
      return 'Regras';
    case 'history':
      return 'Histórico';
    case 'pluggy':
      return 'Pluggy';
    case 'ai':
      return 'IA';
    default:
      return 'Revisar categoria';
  }
}

function normalizePluggyTransaction(rawTx, account, config, ownTaxNumbers = new Set()) {
  if (!rawTx || rawTx.id === undefined || rawTx.id === null) {
    return { skip: 'invalid' };
  }

  const status = String(rawTx.status || '').toUpperCase();
  if (status === 'CANCELLED' || status === 'CANCELED') {
    return { skip: 'filtered' };
  }

  const rawAmount = Number(rawTx.amount);
  if (!Number.isFinite(rawAmount) || rawAmount === 0) {
    return { skip: 'invalid' };
  }

  const dateIso = String(rawTx.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return { skip: 'invalid' };
  }

  const rawDescription = [rawTx.description, rawTx.descriptionRaw].filter(Boolean).join(' ');
  const payerName = extractPayerName(rawTx);
  const merchantName =
    rawTx.merchant?.name || rawTx.merchant?.businessName || '';
  const pluggyCategory = typeof rawTx.category === 'string' ? rawTx.category : '';
  const combinedNorm = normalizeText([rawDescription, merchantName, payerName].filter(Boolean).join(' '));
  const rawCombinedLower = stripAccentsLower([rawDescription, merchantName, payerName].filter(Boolean).join(' '));

  const accountType = String(account?.type || 'BANK').toUpperCase();
  const txTypeRaw = String(rawTx.type || '').toUpperCase();
  let type = 'expense';
  let isRefund = false;

  if (accountType === 'CREDIT') {
    if (txTypeRaw === 'CREDIT' || (!txTypeRaw && rawAmount < 0)) {
      type = 'income';
      isRefund = true;
    } else {
      type = 'expense';
    }
  } else {
    if (txTypeRaw === 'CREDIT' || (!txTypeRaw && rawAmount > 0)) {
      type = 'income';
    } else {
      type = 'expense';
    }
  }

  if (config.ignoreCreditCardPayments && (isBillPayment(combinedNorm) || isBillPayment(rawCombinedLower))) {
    return { skip: 'filtered' };
  }

  // Detecta aplicações e resgates de investimento em contas bancárias
  // antes do filtro de transferência interna, para roteá-los para Investimentos.
  if (accountType !== 'CREDIT') {
    const investmentHit = classifyInvestmentMovement(
      combinedNorm,
      rawCombinedLower,
      pluggyCategory,
      type
    );
    if (investmentHit) {
      const amount = round2(Math.abs(rawAmount));
      if (!(amount > 0)) {
        return { skip: 'invalid' };
      }
      return {
        skip: null,
        kind: 'investment',
        externalId: `pluggy:${String(rawTx.id)}`,
        accountId: String(account.id),
        accountName: String(account?.marketingName || account?.name || 'Banco'),
        amount,
        date: dateIso,
        movementType: investmentHit.movementType,
        investmentCategory: investmentHit.category,
        assetName: investmentHit.assetName,
        title: cleanTransactionTitle(rawTx),
        createdAt:
          typeof rawTx.date === 'string' && !Number.isNaN(Date.parse(rawTx.date))
            ? new Date(rawTx.date).toISOString()
            : `${dateIso}T12:00:00.000Z`,
      };
    }
  }

  if (
    config.ignoreInternalTransfers &&
    (isInternalTransfer(combinedNorm, pluggyCategory) || isInternalTransfer(rawCombinedLower, pluggyCategory))
  ) {
    return { skip: 'filtered' };
  }

  const { payerDoc, receiverDoc, hasPaymentData } = extractCounterpartyDocs(rawTx);
  if (
    config.ignoreInternalTransfers &&
    accountType !== 'CREDIT' &&
    isSameOwnerByDocument({ type, payerDoc, receiverDoc }, ownTaxNumbers)
  ) {
    return { skip: 'filtered' };
  }

  const amount = round2(Math.abs(rawAmount));
  if (!(amount > 0)) {
    return { skip: 'invalid' };
  }

  const title = cleanTransactionTitle(rawTx);
  const cc = rawTx.creditCardMetadata || null;
  const instNum = Number(cc?.installmentNumber);
  const instTotal = Number(cc?.totalInstallments);
  const validInstallment =
    Number.isInteger(instNum) &&
    Number.isInteger(instTotal) &&
    instNum >= 1 &&
    instTotal >= 2 &&
    instNum <= instTotal;

  const purchaseDate =
    typeof cc?.purchaseDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(cc.purchaseDate)
      ? cc.purchaseDate.slice(0, 10)
      : dateIso;

  const installmentGroupId = validInstallment
    ? deterministicUuid(
        `pluggy-inst:${account.id}:${normalizeText(title)}:${purchaseDate}:${instTotal}`
      )
    : null;

  return {
    skip: null,
    externalId: `pluggy:${String(rawTx.id)}`,
    accountId: String(account.id),
    accountType,
    hasPaymentData,
    title,
    amount,
    type,
    date: dateIso,
    isInstallment: validInstallment,
    installmentGroupId,
    installmentNumber: validInstallment ? instNum : null,
    installmentTotal: validInstallment ? instTotal : null,
    accountLabel: accountType === 'CREDIT' ? 'Cartão' : 'Conta',
    isRefund,
    rawDescription,
    merchantName,
    payerName,
    pluggyCategory,
    mcc: cc?.payeeMCC ?? null,
    createdAt:
      typeof rawTx.date === 'string' && !Number.isNaN(Date.parse(rawTx.date))
        ? new Date(rawTx.date).toISOString()
        : `${dateIso}T12:00:00.000Z`,
  };
}

export async function testPluggyConnection({ dataDir, baseUrl } = {}) {
  const cfg = loadPluggyConfig(dataDir);
  if (!cfg.configured) {
    throw new Error('Configure Client ID, Client Secret e Item ID antes de testar a conexão.');
  }

  const apiKey = await authenticate({
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    baseUrl,
  });

  const items = [];
  const accountMap = new Map();
  for (const id of cfg.itemIds) {
    const [itemInfo, itemAccounts] = await Promise.all([
      getItem(apiKey, id, baseUrl),
      listAccounts(apiKey, id, baseUrl),
    ]);
    items.push(itemInfo);
    for (const acc of itemAccounts) {
      accountMap.set(acc.id, acc);
    }
  }
  const accounts = [...accountMap.values()];

  updateConfigMeta(dataDir, { accounts, lastError: null });

  return {
    ok: true,
    item: items[0],
    accounts,
  };
}

export async function syncPluggyNow({
  db,
  dataDir,
  daysOverride,
  baseUrl,
  geminiBaseUrl,
} = {}) {
  const cfg = loadPluggyConfig(dataDir);
  if (!cfg.configured) {
    throw new Error('Meu Pluggy não está configurado. Preencha Client ID, Client Secret e Item ID.');
  }

  const warnings = [];
  const classifiedBy = { rule: 0, history: 0, pluggy: 0, ai: 0, fallback: 0 };

  try {
    const apiKey = await authenticate({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      baseUrl,
    });

    const accountMap = new Map();
    const accountItemIdMap = new Map();
    for (const id of cfg.itemIds) {
      const itemAccounts = await listAccounts(apiKey, id, baseUrl);
      for (const acc of itemAccounts) {
        accountMap.set(acc.id, acc);
        accountItemIdMap.set(acc.id, id);
      }
    }
    const accounts = [...accountMap.values()];
    updateConfigMeta(dataDir, { accounts });

    const selectedSet = new Set(cfg.selectedAccountIds || []);
    const targetAccounts =
      selectedSet.size > 0
        ? accounts.filter((acc) => selectedSet.has(acc.id))
        : accounts;

    const days = parsePositiveInt(daysOverride ?? cfg.syncDays, DEFAULT_SYNC_DAYS, 1, 365);
    const today = new Date();
    const fromDate = new Date(today.getTime() - days * 24 * 60 * 60 * 1000);
    const from = formatDateIso(fromDate);
    const to = formatDateIso(today);

    const existingExternalIds = new Set(
      (db.transactions || [])
        .map((tx) => tx.external_id)
        .filter((id) => typeof id === 'string' && id.length > 0)
    );

    if (!Array.isArray(db.investments)) db.investments = [];
    if (!Array.isArray(db.investmentMovements)) db.investmentMovements = [];

    const existingInvestmentExtIds = new Set(
      db.investmentMovements
        .map((m) => extractPluggyExternalIdFromNotes(m.notes))
        .filter(Boolean)
    );

    // 1. Sincroniza posições reais e movimentações via endpoint oficial /v2/investments
    const itemsWithApiInvestments = new Set();
    const apiMovementSignatures = new Set();
    let syncedInvestmentAssets = 0;
    let importedInvestments = 0;
    let fetched = 0;
    let skippedDuplicates = 0;
    let skippedFiltered = 0;
    let skippedInvalid = 0;

    for (const itemId of cfg.itemIds) {
      let pluggyInvestments = [];
      try {
        pluggyInvestments = await listInvestments(apiKey, itemId, { baseUrl });
      } catch (invErr) {
        warnings.push(
          `Investimentos indisponíveis para o item ${itemId}: ${
            invErr instanceof Error ? invErr.message : 'erro desconhecido'
          }`
        );
        continue;
      }

      if (pluggyInvestments.length === 0) continue;
      itemsWithApiInvestments.add(itemId);

      for (const pInv of pluggyInvestments) {
        const marker = `pluggy-inv:${pInv.id}`;
        const displayName = formatPluggyInvestmentAssetName(pInv);
        const mappedCategory = mapPluggyInvestmentCategory(pInv);
        const normDisplay = normalizeText(displayName);

        let asset = db.investments.find(
          (i) => extractPluggyExternalIdFromNotes(i.notes) === marker
        );
        if (!asset) {
          asset = db.investments.find(
            (i) =>
              !i.is_archived &&
              !extractPluggyExternalIdFromNotes(i.notes) &&
              normalizeText(i.name) === normDisplay
          );
        }

        // Busca movimentações reais do ativo na Pluggy
        const rawInvTxs = await listInvestmentTransactions(apiKey, pInv.id, {
          from,
          to,
          baseUrl,
        });

        const isClosedEmpty =
          pInv.status === 'TOTAL_WITHDRAWAL' &&
          pInv.balance === 0 &&
          rawInvTxs.length === 0;

        if (!asset && isClosedEmpty) {
          continue;
        }

        const nowIso = new Date().toISOString();
        if (!asset) {
          asset = {
            id: crypto.randomUUID(),
            name: displayName,
            category: mappedCategory,
            institution: pInv.institutionName || 'Instituição conectada',
            current_balance: pInv.balance,
            notes: buildPluggyInvestmentAssetNotes(pInv),
            is_archived: false,
            created_at: nowIso,
            updated_at: nowIso,
          };
          db.investments.push(asset);
        } else {
          asset.current_balance = pInv.balance;
          if (!asset.institution && pInv.institutionName) {
            asset.institution = pInv.institutionName;
          }
          if (asset.category === 'other' && mappedCategory !== 'other') {
            asset.category = mappedCategory;
          }
          if (extractPluggyExternalIdFromNotes(asset.notes) !== marker) {
            asset.notes = asset.notes
              ? `${asset.notes} · [${marker}]`
              : buildPluggyInvestmentAssetNotes(pInv);
          }
          asset.updated_at = nowIso;
        }
        syncedInvestmentAssets += 1;

        let importedForThisAsset = 0;
        for (const itx of rawInvTxs) {
          if (!itx || itx.id === undefined || itx.id === null) continue;
          const itxTypeRaw = String(itx.type || '').toUpperCase();
          if (itxTypeRaw !== 'BUY' && itxTypeRaw !== 'SELL') continue;

          const amountRaw = Number(itx.amount ?? itx.netAmount ?? itx.value);
          const amount = round2(Math.abs(amountRaw));
          if (!Number.isFinite(amount) || !(amount > 0)) continue;

          const dateIso = String(itx.tradeDate || itx.date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) continue;

          const movType = itxTypeRaw === 'SELL' ? 'redemption' : 'contribution';
          const extKey = `pluggy-inv-tx:${String(itx.id)}`;
          apiMovementSignatures.add(`${dateIso}|${movType}|${amount.toFixed(2)}`);

          if (existingInvestmentExtIds.has(extKey)) {
            skippedDuplicates += 1;
            continue;
          }
          existingInvestmentExtIds.add(extKey);

          const desc = String(itx.description || '').trim() || (movType === 'contribution' ? 'Aplicação' : 'Resgate');
          db.investmentMovements.push({
            id: crypto.randomUUID(),
            investment_id: asset.id,
            type: movType,
            amount,
            date: dateIso,
            notes: `${desc} · Pluggy [${extKey}]`,
            created_at:
              typeof itx.date === 'string' && !Number.isNaN(Date.parse(itx.date))
                ? new Date(itx.date).toISOString()
                : `${dateIso}T12:00:00.000Z`,
          });
          importedInvestments += 1;
          importedForThisAsset += 1;
        }

        // Se a instituição não retornou histórico de transações do ativo mas informou o valor original aplicado,
        // registra 1 aporte inicial (sem alterar o saldo real) para calcular o rendimento corretamente.
        const hasAnyMovement = db.investmentMovements.some((m) => m.investment_id === asset.id);
        const initKey = `pluggy-inv-init:${pInv.id}`;
        if (
          importedForThisAsset === 0 &&
          !hasAnyMovement &&
          pInv.amountOriginal !== null &&
          pInv.amountOriginal > 0 &&
          !existingInvestmentExtIds.has(initKey)
        ) {
          const initDate = pInv.issueDate || to;
          existingInvestmentExtIds.add(initKey);
          db.investmentMovements.push({
            id: crypto.randomUUID(),
            investment_id: asset.id,
            type: 'contribution',
            amount: pInv.amountOriginal,
            date: initDate,
            notes: `Valor aplicado inicial · Pluggy [${initKey}]`,
            created_at: `${initDate}T12:00:00.000Z`,
          });
          importedInvestments += 1;
        }
      }
    }

    const ownTaxNumbers = new Set(
      accounts
        .map((acc) => extractFullDocumentDigits(acc.taxNumber))
        .filter(Boolean)
    );

    const normalizedPool = [];
    const investmentCandidates = [];
    const seenExternalInPool = new Set();

    for (const account of targetAccounts) {
      const accountItemId = accountItemIdMap.get(account.id);
      const rawTxs = await listTransactions(apiKey, account.id, { from, to, baseUrl });
      fetched += rawTxs.length;

      for (const rawTx of rawTxs) {
        const normalized = normalizePluggyTransaction(rawTx, account, cfg, ownTaxNumbers);
        if (normalized.skip === 'invalid') {
          skippedInvalid += 1;
          continue;
        }
        if (normalized.skip === 'filtered') {
          skippedFiltered += 1;
          continue;
        }
        if (normalized.kind === 'investment') {
          const sig = `${normalized.date}|${normalized.movementType}|${normalized.amount.toFixed(2)}`;
          // Se a instituição já expôs posições reais em /v2/investments ou se a mesma operação já veio da API de investimentos,
          // apenas filtramos a linha do extrato bancário para não virar gasto nem duplicar o aporte.
          if (
            (accountItemId && itemsWithApiInvestments.has(accountItemId)) ||
            apiMovementSignatures.has(sig)
          ) {
            skippedFiltered += 1;
            continue;
          }
          if (
            seenExternalInPool.has(normalized.externalId) ||
            existingInvestmentExtIds.has(normalized.externalId)
          ) {
            skippedDuplicates += 1;
            continue;
          }
          seenExternalInPool.add(normalized.externalId);
          existingInvestmentExtIds.add(normalized.externalId);
          investmentCandidates.push(normalized);
          continue;
        }
        if (seenExternalInPool.has(normalized.externalId)) {
          skippedDuplicates += 1;
          continue;
        }
        seenExternalInPool.add(normalized.externalId);
        normalizedPool.push(normalized);
      }
    }

    const internalPairIds = cfg.ignoreInternalTransfers
      ? findInternalTransferPairExternalIds(normalizedPool)
      : new Set();

    const candidates = [];
    for (const normalized of normalizedPool) {
      if (internalPairIds.has(normalized.externalId)) {
        skippedFiltered += 1;
        continue;
      }
      if (existingExternalIds.has(normalized.externalId)) {
        skippedDuplicates += 1;
        continue;
      }
      existingExternalIds.add(normalized.externalId);
      candidates.push(normalized);
    }

    let imported = 0;
    if (candidates.length > 0) {
      const rules = loadClassifierRules(dataDir);
      const classifierItems = candidates.map((c) => ({
        key: c.externalId,
        title: c.title,
        rawDescription: c.rawDescription,
        merchantName: c.merchantName,
        payerName: c.payerName,
        pluggyCategory: c.pluggyCategory,
        mcc: c.mcc,
        type: c.type,
        amount: c.amount,
      }));

      const geminiConfig = cfg.geminiApiKey
        ? { apiKey: cfg.geminiApiKey, model: cfg.geminiModel }
        : null;

      const classified = await classifyTransactionsBatch({
        items: classifierItems,
        categories: db.categories,
        existingTransactions: db.transactions,
        rules,
        geminiConfig,
        geminiBaseUrl,
      });

      warnings.push(...classified.warnings);

      for (const aiRule of classified.learnedAiRules) {
        try {
          addClassifierRule(dataDir, aiRule);
        } catch {
          // non-fatal
        }
      }

      const createdRows = [];
      for (const c of candidates) {
        const decision = classified.results.get(c.externalId);
        const clsSource = decision?.source || 'fallback';
        classifiedBy[clsSource] = (classifiedBy[clsSource] || 0) + 1;

        const noteParts = ['Nubank', c.accountLabel];
        if (c.isRefund) noteParts.push('Estorno cartão');
        if (clsSource === 'fallback') {
          noteParts.push('Revisar categoria');
        } else {
          noteParts.push(`Auto (${formatAutoSourceLabel(clsSource)})`);
        }

        createdRows.push({
          id: crypto.randomUUID(),
          title: c.title,
          amount: c.amount,
          type: c.type,
          category_id: decision?.categoryId || db.categories[0]?.id || '',
          date: c.date,
          is_installment: c.isInstallment,
          installment_group_id: c.installmentGroupId,
          installment_number: c.installmentNumber,
          installment_total: c.installmentTotal,
          notes: noteParts.join(' · '),
          created_at: c.createdAt,
          external_id: c.externalId,
          source: 'pluggy',
          classification_source: clsSource,
        });
      }

      db.transactions.push(...createdRows);
      db.transactions.sort((a, b) =>
        a.date !== b.date
          ? b.date.localeCompare(a.date)
          : b.created_at.localeCompare(a.created_at)
      );
      imported = createdRows.length;
    }

    if (investmentCandidates.length > 0) {
      // Ordena cronologicamente para manter o saldo incremental consistente
      investmentCandidates.sort((a, b) =>
        a.date !== b.date
          ? a.date.localeCompare(b.date)
          : a.createdAt.localeCompare(b.createdAt)
      );

      for (const invCand of investmentCandidates) {
        const targetNormName = normalizeText(invCand.assetName);
        let asset = db.investments.find(
          (i) => !i.is_archived && normalizeText(i.name) === targetNormName
        );
        if (!asset) {
          const nowIso = new Date().toISOString();
          asset = {
            id: crypto.randomUUID(),
            name: invCand.assetName,
            category: invCand.investmentCategory,
            institution: invCand.accountName || 'Banco',
            current_balance: 0,
            notes: 'Criado automaticamente pela sincronização Pluggy',
            is_archived: false,
            created_at: nowIso,
            updated_at: nowIso,
          };
          db.investments.push(asset);
        }

        const movement = {
          id: crypto.randomUUID(),
          investment_id: asset.id,
          type: invCand.movementType,
          amount: invCand.amount,
          date: invCand.date,
          notes: `${invCand.title} · Auto [${invCand.externalId}]`,
          created_at: invCand.createdAt,
        };
        db.investmentMovements.push(movement);

        const currentBal = Number(asset.current_balance) || 0;
        asset.current_balance =
          invCand.movementType === 'contribution'
            ? round2(currentBal + invCand.amount)
            : Math.max(0, round2(currentBal - invCand.amount));
        asset.updated_at = new Date().toISOString();
        importedInvestments += 1;
      }
    }

    if (importedInvestments > 0) {
      db.investmentMovements.sort((a, b) =>
        a.date !== b.date
          ? b.date.localeCompare(a.date)
          : b.created_at.localeCompare(a.created_at)
      );
    }

    const syncedAt = new Date().toISOString();
    const summary = {
      ok: true,
      fetched,
      imported,
      importedInvestments,
      syncedInvestmentAssets,
      skippedDuplicates,
      skippedFiltered,
      skippedInvalid,
      classifiedBy,
      warnings,
      accountsProcessed: targetAccounts.length,
      syncedAt,
      from,
      to,
    };

    updateConfigMeta(dataDir, {
      lastSyncAt: syncedAt,
      lastSyncSummary: summary,
      lastError: null,
    });

    return summary;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar com o Meu Pluggy.';
    updateConfigMeta(dataDir, { lastError: message });
    throw err;
  }
}

export async function reclassifyUncategorizedTransactions({
  db,
  dataDir,
  geminiBaseUrl,
} = {}) {
  const outrosIds = new Set(
    (db.categories || [])
      .filter((c) => normalizeText(c.name) === 'outros')
      .map((c) => c.id)
  );

  const targets = (db.transactions || []).filter((tx) => outrosIds.has(tx.category_id));
  const classifiedBy = { rule: 0, history: 0, pluggy: 0, ai: 0, fallback: 0 };

  if (targets.length === 0) {
    return {
      ok: true,
      updatedCount: 0,
      totalChecked: 0,
      classifiedBy,
      warnings: [],
    };
  }

  const targetIds = new Set(targets.map((t) => t.id));
  const referenceHistory = (db.transactions || []).filter((tx) => !targetIds.has(tx.id));
  const rules = loadClassifierRules(dataDir);
  const cfg = loadPluggyConfig(dataDir);
  const geminiConfig = cfg.geminiApiKey
    ? { apiKey: cfg.geminiApiKey, model: cfg.geminiModel }
    : null;

  const items = targets.map((tx) => ({
    key: tx.id,
    title: tx.title,
    rawDescription: tx.title,
    merchantName: '',
    payerName: '',
    pluggyCategory: '',
    mcc: null,
    type: tx.type,
    amount: tx.amount,
  }));

  const classified = await classifyTransactionsBatch({
    items,
    categories: db.categories,
    existingTransactions: referenceHistory,
    rules,
    geminiConfig,
    geminiBaseUrl,
  });

  for (const aiRule of classified.learnedAiRules) {
    try {
      addClassifierRule(dataDir, aiRule);
    } catch {
      // non-fatal
    }
  }

  let updatedCount = 0;
  db.transactions = db.transactions.map((tx) => {
    if (!targetIds.has(tx.id)) return tx;
    const decision = classified.results.get(tx.id);
    if (!decision || !decision.categoryId || decision.categoryId === tx.category_id) {
      classifiedBy.fallback += 1;
      return tx;
    }

    updatedCount += 1;
    classifiedBy[decision.source] = (classifiedBy[decision.source] || 0) + 1;

    let nextNotes = tx.notes;
    if (typeof nextNotes === 'string' && nextNotes.includes('Revisar categoria')) {
      nextNotes = nextNotes.replace(
        'Revisar categoria',
        `Auto (${formatAutoSourceLabel(decision.source)})`
      );
    }

    return {
      ...tx,
      category_id: decision.categoryId,
      classification_source: decision.source,
      notes: nextNotes,
    };
  });

  return {
    ok: true,
    updatedCount,
    totalChecked: targets.length,
    classifiedBy,
    warnings: classified.warnings,
  };
}
