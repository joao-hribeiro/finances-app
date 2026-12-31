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

const INTERNAL_TRANSFER_PATTERNS = [
  'aplicacao rdb',
  'resgate rdb',
  'dinheiro guardado',
  'guardar dinheiro',
  'resgate dinheiro guardado',
  'caixinha',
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

function isGenericInstitution(name) {
  const lower = stripAccentsLower(name);
  return (
    !lower ||
    lower === 'meupluggy' ||
    lower === 'meu pluggy' ||
    lower === 'pluggy' ||
    lower === 'gold' ||
    lower === 'platinum' ||
    lower === 'black' ||
    lower === 'infinite'
  );
}

function detectKnownBank(rawText) {
  const lower = stripAccentsLower(rawText);
  if (!lower) return null;
  if (lower.includes('nu pagamentos') || lower.includes('nubank')) return 'Nubank';
  if (lower.includes('banco inter') || /\binter\b/.test(lower)) return 'Banco Inter';
  if (lower.includes('mercado pago')) return 'Mercado Pago';
  if (lower.includes('itau')) return 'Itaú';
  if (lower.includes('bradesco')) return 'Bradesco';
  if (lower.includes('santander')) return 'Santander';
  if (lower.includes('banco do brasil')) return 'Banco do Brasil';
  if (lower.includes('caixa economica') || /\bcaixa\b/.test(lower)) return 'Caixa';
  if (lower.includes('c6 bank') || /\bc6\b/.test(lower)) return 'C6 Bank';
  if (lower.includes('btg pactual') || /\bbtg\b/.test(lower)) return 'BTG Pactual';
  if (lower.includes('picpay')) return 'PicPay';
  if (lower.includes('pagbank') || lower.includes('pagseguro')) return 'PagBank';
  if (lower.includes('sicoob')) return 'Sicoob';
  if (lower.includes('sicredi')) return 'Sicredi';
  if (lower.includes('xp investimentos') || /\bxp\b/.test(lower)) return 'XP';
  return null;
}

function resolveInstitutionName(connectorName, account, itemInstitution = null) {
  const rawName = [account?.name, account?.marketingName].filter(Boolean).join(' ').trim();
  const knownFromAccount = detectKnownBank(rawName);
  if (knownFromAccount) return knownFromAccount;

  if (itemInstitution && !isGenericInstitution(itemInstitution)) {
    return itemInstitution;
  }

  const fromConnector = typeof connectorName === 'string' ? connectorName.trim() : '';
  if (fromConnector && !isGenericInstitution(fromConnector)) {
    return detectKnownBank(fromConnector) || fromConnector;
  }

  const fallback = typeof account?.name === 'string' ? account.name.trim() : '';
  if (fallback && !isGenericInstitution(fallback)) return fallback;

  const marketingFallback =
    typeof account?.marketingName === 'string' ? account.marketingName.trim() : '';
  if (marketingFallback && !isGenericInstitution(marketingFallback)) return marketingFallback;

  return fromConnector || null;
}

function resolveItemInstitution(connectorName, itemAccounts) {
  const bankAccounts = (itemAccounts || []).filter(
    (acc) => String(acc?.type || '').toUpperCase() !== 'CREDIT'
  );
  for (const acc of [...bankAccounts, ...(itemAccounts || [])]) {
    const rawName = [acc?.name, acc?.marketingName].filter(Boolean).join(' ').trim();
    const known = detectKnownBank(rawName);
    if (known) return known;
  }
  for (const acc of bankAccounts) {
    const candidate = typeof acc?.name === 'string' ? acc.name.trim() : '';
    if (candidate && !isGenericInstitution(candidate)) return candidate;
  }
  const fromConnector = typeof connectorName === 'string' ? connectorName.trim() : '';
  if (fromConnector && !isGenericInstitution(fromConnector)) {
    return detectKnownBank(fromConnector) || fromConnector;
  }
  return null;
}

function normalizePluggyTransaction(rawTx, account, config, ownTaxNumbers = new Set(), institution = null) {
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

  if (config.ignoreCreditCardPayments && (isBillPayment(combinedNorm) || isBillPayment(rawCombinedLower))) {
    return { skip: 'filtered' };
  }
  if (
    config.ignoreInternalTransfers &&
    (isInternalTransfer(combinedNorm, pluggyCategory) || isInternalTransfer(rawCombinedLower, pluggyCategory))
  ) {
    return { skip: 'filtered' };
  }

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
    institution: resolveInstitutionName(institution, account),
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
    const accountInstitutionMap = new Map();
    for (const id of cfg.itemIds) {
      let connectorName = null;
      try {
        const itemInfo = await getItem(apiKey, id, baseUrl);
        connectorName = itemInfo?.connectorName || null;
      } catch {
        connectorName = null;
      }
      const itemAccounts = await listAccounts(apiKey, id, baseUrl);
      const itemInstitution = resolveItemInstitution(connectorName, itemAccounts);
      for (const acc of itemAccounts) {
        accountMap.set(acc.id, acc);
        accountInstitutionMap.set(
          acc.id,
          resolveInstitutionName(connectorName, acc, itemInstitution)
        );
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

    const existingByExternalId = new Map();
    for (const tx of db.transactions || []) {
      if (typeof tx.external_id === 'string' && tx.external_id.length > 0) {
        existingByExternalId.set(tx.external_id, tx);
      }
    }
    const existingExternalIds = new Set(existingByExternalId.keys());

    const ownTaxNumbers = new Set(
      accounts
        .map((acc) => extractFullDocumentDigits(acc.taxNumber))
        .filter(Boolean)
    );

    let fetched = 0;
    let skippedDuplicates = 0;
    let backfilledInstitutions = 0;
    let skippedFiltered = 0;
    let skippedInvalid = 0;
    const normalizedPool = [];
    const seenExternalInPool = new Set();

    for (const account of targetAccounts) {
      const rawTxs = await listTransactions(apiKey, account.id, { from, to, baseUrl });
      fetched += rawTxs.length;
      const accountInstitution = accountInstitutionMap.get(account.id) || null;

      for (const rawTx of rawTxs) {
        const normalized = normalizePluggyTransaction(
          rawTx,
          account,
          cfg,
          ownTaxNumbers,
          accountInstitution
        );
        if (normalized.skip === 'invalid') {
          skippedInvalid += 1;
          continue;
        }
        if (normalized.skip === 'filtered') {
          skippedFiltered += 1;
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
        const existingTx = existingByExternalId.get(normalized.externalId);
        if (
          existingTx &&
          normalized.institution &&
          !isGenericInstitution(normalized.institution) &&
          isGenericInstitution(existingTx.institution)
        ) {
          existingTx.institution = normalized.institution;
          backfilledInstitutions += 1;
        }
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

        const noteParts = [c.institution || 'Pluggy', c.accountLabel];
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
          institution: c.institution || null,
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

    const syncedAt = new Date().toISOString();
    const summary = {
      ok: true,
      fetched,
      imported,
      skippedDuplicates,
      backfilledInstitutions,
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
