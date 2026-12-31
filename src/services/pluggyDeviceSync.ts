import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createInstallmentTransactions,
  fetchAllDataForExport,
  updateTransaction,
} from '@/services/financeService';
import type {
  ClassificationSource,
  TransactionInsert,
  TransactionType,
} from '@/types/finance';
import type {
  ClassifierRule,
  ClassifierRuleMatchType,
  PluggyAccountSummary,
  PluggyConfigPatch,
  PluggyStatusResponse,
  PluggySyncBreakdown,
  PluggySyncResult,
  PluggyTestResult,
  ReclassifyResult,
} from '@/types/pluggy';
import {
  classifyTransactionsBatch,
  cleanTransactionTitle,
  extractLearnedPattern,
  normalizeText,
  type PluggyRawTransaction,
} from '@/utils/transactionClassifier';
import { generateUUID } from '@/utils/uuid';

const PLUGGY_CONFIG_KEY = '@financeiro/pluggy-config-v1';
const CLASSIFIER_RULES_KEY = '@financeiro/classifier-rules-v1';
const PLUGGY_BASE_URL = 'https://api.pluggy.ai';
const AUTH_TTL_MS = 90 * 60 * 1000;
const MAX_PAGES = 30;
const PAGE_SIZE = 500;
const REQUEST_TIMEOUT_MS = 25000;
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

function stripAccentsLower(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extractFullDocumentDigits(rawValue?: string | null): string {
  if (typeof rawValue !== 'string') return '';
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.includes('*')) return '';
  const digits = trimmed.replace(/\D/g, '');
  return digits.length === 11 || digits.length === 14 ? digits : '';
}

function isInternalTransferText(normText: string, rawCategory: string): boolean {
  if (INTERNAL_TRANSFER_PATTERNS.some((p) => normText.includes(p))) return true;
  const catLower = stripAccentsLower(rawCategory);
  return Boolean(
    catLower && INTERNAL_TRANSFER_CATEGORY_PATTERNS.some((p) => catLower.includes(p))
  );
}

function isSameOwnerByDocument(
  type: TransactionType,
  payerDoc: string,
  receiverDoc: string,
  ownTaxNumbers: Set<string>
): boolean {
  if (payerDoc && receiverDoc && payerDoc === receiverDoc) return true;
  if (ownTaxNumbers.size === 0) return false;
  if (type === 'expense' && receiverDoc && ownTaxNumbers.has(receiverDoc)) return true;
  if (type === 'income' && payerDoc && ownTaxNumbers.has(payerDoc)) return true;
  return false;
}

function dateDiffDays(aIso: string, bIso: string): number {
  const aMs = Date.parse(`${aIso}T00:00:00Z`);
  const bMs = Date.parse(`${bIso}T00:00:00Z`);
  if (Number.isNaN(aMs) || Number.isNaN(bMs)) return Infinity;
  return Math.abs(Math.round((aMs - bMs) / (24 * 60 * 60 * 1000)));
}

interface StoredPluggyConfig {
  clientId?: string;
  clientSecret?: string;
  itemId?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  autoSyncMinutes?: number;
  syncDays?: number;
  ignoreCreditCardPayments?: boolean;
  ignoreInternalTransfers?: boolean;
  selectedAccountIds?: string[];
  accounts?: PluggyAccountSummary[];
  lastSyncAt?: string | null;
  lastSyncSummary?: PluggySyncResult | null;
  lastError?: string | null;
}

let cachedAuth: { key: string; apiKey: string; expiresAt: number } | null = null;
let syncLock = false;

function maskSecret(value?: string | null): string | null {
  const str = String(value || '').trim();
  if (!str) return null;
  if (str.length <= 4) return '••••';
  return `••••${str.slice(-4)}`;
}

function parseItemIds(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  const source = Array.isArray(raw) ? raw.join(',') : String(raw);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of source.split(/[\s,;]+/)) {
    const clean = part.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function maskItemIds(raw?: string | string[] | null): string | null {
  const ids = parseItemIds(raw);
  if (ids.length === 0) return null;
  if (ids.length === 1) return maskSecret(ids[0]);
  return `${ids.length} itens (${ids.map((id) => maskSecret(id)).join(', ')})`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatDateIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parsePositiveInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

/**
 * Pure-JS deterministic RFC-4122 v4-formatted UUID (zero node:crypto dependency).
 */
function deterministicUuidFromKey(key: string): string {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b1, 0x85ebca6b];
  const hashes = seeds.map((seed, sIdx) => {
    let h = seed >>> 0;
    for (let i = 0; i < key.length; i += 1) {
      h ^= key.charCodeAt(i) + sIdx * 31;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= key.length + sIdx;
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  });

  const hex = hashes.map((n) => n.toString(16).padStart(8, '0')).join('');
  const variantNibble = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variantNibble}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function readStoredConfig(): Promise<StoredPluggyConfig> {
  const raw = await AsyncStorage.getItem(PLUGGY_CONFIG_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredPluggyConfig) : {};
  } catch {
    return {};
  }
}

async function writeStoredConfig(cfg: StoredPluggyConfig): Promise<void> {
  await AsyncStorage.setItem(PLUGGY_CONFIG_KEY, JSON.stringify(cfg));
}

async function updateConfigMeta(patch: Partial<StoredPluggyConfig>): Promise<void> {
  const current = await readStoredConfig();
  await writeStoredConfig({ ...current, ...patch });
}

function resolveStatus(cfg: StoredPluggyConfig): PluggyStatusResponse {
  const clientId = (cfg.clientId ?? '').trim();
  const clientSecret = (cfg.clientSecret ?? '').trim();
  const itemIds = parseItemIds(cfg.itemId);
  const geminiApiKey = (cfg.geminiApiKey ?? '').trim();

  const configured = Boolean(clientId && clientSecret && itemIds.length > 0);
  return {
    configured,
    configSource: configured || clientId || clientSecret || itemIds.length > 0 ? 'file' : 'none',
    hasClientId: Boolean(clientId),
    hasClientSecret: Boolean(clientSecret),
    hasItemId: itemIds.length > 0,
    hasGeminiKey: Boolean(geminiApiKey),
    clientIdHint: maskSecret(clientId),
    clientSecretHint: maskSecret(clientSecret),
    itemIdHint: maskItemIds(itemIds),
    geminiKeyHint: maskSecret(geminiApiKey),
    geminiModel: (cfg.geminiModel ?? '').trim() || DEFAULT_GEMINI_MODEL,
    autoSyncMinutes: 0,
    syncDays: parsePositiveInt(cfg.syncDays, DEFAULT_SYNC_DAYS, 1, 365),
    ignoreCreditCardPayments:
      cfg.ignoreCreditCardPayments !== undefined ? Boolean(cfg.ignoreCreditCardPayments) : true,
    ignoreInternalTransfers:
      cfg.ignoreInternalTransfers !== undefined ? Boolean(cfg.ignoreInternalTransfers) : true,
    selectedAccountIds: Array.isArray(cfg.selectedAccountIds)
      ? cfg.selectedAccountIds.map(String).filter(Boolean)
      : [],
    accounts: Array.isArray(cfg.accounts) ? cfg.accounts : [],
    lastSyncAt: typeof cfg.lastSyncAt === 'string' ? cfg.lastSyncAt : null,
    lastSyncSummary: cfg.lastSyncSummary ?? null,
    lastError: typeof cfg.lastError === 'string' ? cfg.lastError : null,
    syncInProgress: syncLock,
  };
}

export async function getDevicePluggyStatus(): Promise<PluggyStatusResponse> {
  const cfg = await readStoredConfig();
  return resolveStatus(cfg);
}

export async function saveDevicePluggyConfig(
  patch: PluggyConfigPatch
): Promise<PluggyStatusResponse> {
  const current = await readStoredConfig();
  const next: StoredPluggyConfig = { ...current };

  if (patch.clientId !== undefined) {
    next.clientId = patch.clientId.trim();
  }
  if (patch.clearClientSecret) {
    next.clientSecret = '';
  } else if (patch.clientSecret !== undefined && patch.clientSecret.trim() !== '') {
    next.clientSecret = patch.clientSecret.trim();
  }
  if (patch.itemId !== undefined) {
    next.itemId = patch.itemId.trim();
  }
  if (patch.clearGeminiApiKey) {
    next.geminiApiKey = '';
  } else if (patch.geminiApiKey !== undefined && patch.geminiApiKey.trim() !== '') {
    next.geminiApiKey = patch.geminiApiKey.trim();
  }
  if (patch.geminiModel !== undefined && patch.geminiModel.trim() !== '') {
    next.geminiModel = patch.geminiModel.trim();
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

  await writeStoredConfig(next);
  cachedAuth = null;
  return resolveStatus(next);
}

// -----------------------------------------------------------------------------
// Rules Storage on Device (AsyncStorage)
// -----------------------------------------------------------------------------
export async function fetchDeviceClassifierRules(): Promise<ClassifierRule[]> {
  const raw = await AsyncStorage.getItem(CLASSIFIER_RULES_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is ClassifierRule =>
        Boolean(r) &&
        typeof (r as ClassifierRule).id === 'string' &&
        typeof (r as ClassifierRule).pattern === 'string' &&
        ((r as ClassifierRule).type === 'expense' || (r as ClassifierRule).type === 'income') &&
        typeof (r as ClassifierRule).categoryName === 'string'
    );
  } catch {
    return [];
  }
}

async function writeDeviceClassifierRules(rules: ClassifierRule[]): Promise<void> {
  await AsyncStorage.setItem(CLASSIFIER_RULES_KEY, JSON.stringify(rules));
}

export async function createDeviceClassifierRule(input: {
  pattern: string;
  matchType?: ClassifierRuleMatchType;
  type: TransactionType;
  categoryName: string;
  source?: ClassifierRule['source'];
}): Promise<ClassifierRule> {
  const patternRaw = input.pattern.trim();
  const matchType: ClassifierRuleMatchType =
    input.matchType === 'exact' || input.matchType === 'regex' ? input.matchType : 'contains';
  const categoryName = input.categoryName.trim();
  const source = input.source ?? 'manual';

  if (!patternRaw) throw new Error('Informe a palavra-chave da regra.');
  if (!categoryName) throw new Error('Informe a categoria da regra.');

  const storedPattern = matchType === 'regex' ? patternRaw : normalizeText(patternRaw);
  if (!storedPattern || storedPattern.length < 2) {
    throw new Error('A palavra-chave deve ter pelo menos 2 caracteres.');
  }
  if (matchType === 'regex') {
    try {
      new RegExp(storedPattern, 'i');
    } catch {
      throw new Error('Expressão regular inválida.');
    }
  }

  const rules = await fetchDeviceClassifierRules();
  const nowIso = new Date().toISOString();
  const existingIdx = rules.findIndex(
    (r) =>
      r.type === input.type &&
      r.matchType === matchType &&
      r.pattern.toLowerCase() === storedPattern.toLowerCase()
  );

  if (existingIdx >= 0) {
    const updated: ClassifierRule = {
      ...rules[existingIdx],
      categoryName,
      source:
        source === 'manual'
          ? 'manual'
          : rules[existingIdx].source === 'manual'
            ? 'manual'
            : source,
      updatedAt: nowIso,
    };
    rules[existingIdx] = updated;
    await writeDeviceClassifierRules(rules);
    return updated;
  }

  const created: ClassifierRule = {
    id: generateUUID(),
    pattern: storedPattern,
    matchType,
    type: input.type,
    categoryName,
    source,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  rules.unshift(created);
  await writeDeviceClassifierRules(rules);
  return created;
}

export async function deleteDeviceClassifierRule(id: string): Promise<void> {
  const rules = await fetchDeviceClassifierRules();
  const next = rules.filter((r) => r.id !== id);
  await writeDeviceClassifierRules(next);
}

export async function learnDeviceRuleFromCorrection(input: {
  title: string;
  type: TransactionType;
  categoryName: string;
}): Promise<ClassifierRule | null> {
  const pattern = extractLearnedPattern(input.title);
  const cleanCat = input.categoryName.trim();
  if (!pattern || !cleanCat || normalizeText(cleanCat) === 'outros') {
    return null;
  }

  const rules = await fetchDeviceClassifierRules();
  const existingManual = rules.find(
    (r) =>
      r.type === input.type &&
      r.source === 'manual' &&
      r.pattern.toLowerCase() === pattern.toLowerCase()
  );
  if (existingManual && existingManual.categoryName === cleanCat) {
    return existingManual;
  }

  return createDeviceClassifierRule({
    pattern,
    matchType: 'contains',
    type: input.type,
    categoryName: cleanCat,
    source: 'learned',
  });
}

// -----------------------------------------------------------------------------
// Pluggy HTTP Client (on-device fetch)
// -----------------------------------------------------------------------------
async function fetchJson(
  url: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo esgotado ao comunicar com a API da Pluggy.');
    }
    throw new Error('Não foi possível conectar à API da Pluggy. Verifique sua internet.');
  } finally {
    clearTimeout(timeout);
  }

  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = null;
    }
  }
  return { ok: res.ok, status: res.status, data };
}

function extractErrorMsg(
  data: Record<string, unknown> | null,
  fallback: string
): string {
  if (data) {
    if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
    if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
  }
  return fallback;
}

async function authenticateDevice(clientId: string, clientSecret: string): Promise<string> {
  const cacheKey = `${clientId}:${clientSecret.length}:${clientSecret.slice(-4)}`;
  if (cachedAuth && cachedAuth.key === cacheKey && cachedAuth.expiresAt > Date.now()) {
    return cachedAuth.apiKey;
  }

  const res = await fetchJson(`${PLUGGY_BASE_URL}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Client ID ou Client Secret inválidos na Pluggy.');
  }
  if (!res.ok) {
    throw new Error(extractErrorMsg(res.data, `Falha ao autenticar na Pluggy (HTTP ${res.status}).`));
  }

  const apiKey = typeof res.data?.apiKey === 'string' ? res.data.apiKey : '';
  if (!apiKey) {
    throw new Error('Resposta de autenticação da Pluggy não retornou apiKey.');
  }

  cachedAuth = { key: cacheKey, apiKey, expiresAt: Date.now() + AUTH_TTL_MS };
  return apiKey;
}

async function fetchPluggyItem(apiKey: string, itemId: string) {
  const res = await fetchJson(`${PLUGGY_BASE_URL}/items/${encodeURIComponent(itemId)}`, {
    method: 'GET',
    headers: { 'X-API-KEY': apiKey },
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Acesso negado ao consultar o Item na Pluggy. Verifique suas credenciais.');
  }
  if (res.status === 404) {
    throw new Error('Item do Meu Pluggy não encontrado. Confira o Item ID no Dashboard.');
  }
  if (!res.ok) {
    throw new Error(extractErrorMsg(res.data, `Erro ao consultar conexão (HTTP ${res.status}).`));
  }

  const item = res.data ?? {};
  const connector = item.connector as { name?: unknown } | undefined;
  return {
    id: typeof item.id === 'string' ? item.id : itemId,
    status: typeof item.status === 'string' ? item.status : null,
    executionStatus: typeof item.executionStatus === 'string' ? item.executionStatus : null,
    connectorName: typeof connector?.name === 'string' ? connector.name : null,
    lastUpdatedAt: typeof item.lastUpdatedAt === 'string' ? item.lastUpdatedAt : null,
  };
}

async function fetchPluggyAccounts(
  apiKey: string,
  itemId: string
): Promise<PluggyAccountSummary[]> {
  const res = await fetchJson(
    `${PLUGGY_BASE_URL}/accounts?itemId=${encodeURIComponent(itemId)}`,
    {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey },
    }
  );

  if (res.status === 401 || res.status === 403) {
    throw new Error('Acesso negado ao listar contas na Pluggy.');
  }
  if (!res.ok) {
    throw new Error(extractErrorMsg(res.data, `Erro ao listar contas (HTTP ${res.status}).`));
  }

  const results = Array.isArray(res.data?.results) ? res.data.results : [];
  return results.map((raw) => {
    const acc = raw as Record<string, unknown>;
    return {
      id: String(acc.id),
      type: String(acc.type || 'BANK').toUpperCase(),
      subtype: typeof acc.subtype === 'string' ? acc.subtype : null,
      name: String(acc.name || acc.marketingName || 'Conta'),
      marketingName: typeof acc.marketingName === 'string' ? acc.marketingName : null,
      number: typeof acc.number === 'string' ? acc.number : null,
      balance:
        typeof acc.balance === 'number' && Number.isFinite(acc.balance) ? acc.balance : null,
      currencyCode: typeof acc.currencyCode === 'string' ? acc.currencyCode : 'BRL',
      taxNumber: typeof acc.taxNumber === 'string' ? acc.taxNumber : null,
      owner: typeof acc.owner === 'string' ? acc.owner : null,
    };
  });
}

function resolveNextUrl(nextValue: string): string | null {
  const next = nextValue.trim();
  if (!next) return null;
  if (next.startsWith('http://') || next.startsWith('https://')) return next;
  if (next.startsWith('?')) return `${PLUGGY_BASE_URL}/v2/transactions${next}`;
  if (next.startsWith('/')) return `${PLUGGY_BASE_URL}${next}`;
  return `${PLUGGY_BASE_URL}/v2/transactions?${next}`;
}

async function fetchPluggyTransactionsLegacy(
  apiKey: string,
  accountId: string,
  from: string,
  to: string
): Promise<PluggyRawTransaction[]> {
  const all: PluggyRawTransaction[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_PAGES) {
    const params = new URLSearchParams({
      accountId,
      from,
      to,
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    const res = await fetchJson(`${PLUGGY_BASE_URL}/transactions?${params.toString()}`, {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey },
    });
    if (!res.ok) {
      throw new Error(extractErrorMsg(res.data, `Erro ao buscar transações (HTTP ${res.status}).`));
    }
    const batch = Array.isArray(res.data?.results)
      ? (res.data.results as PluggyRawTransaction[])
      : [];
    all.push(...batch);
    const reported = Number(res.data?.totalPages);
    totalPages = Number.isFinite(reported) && reported >= 1 ? reported : page;
    page += 1;
  }

  return all;
}

async function fetchPluggyTransactions(
  apiKey: string,
  accountId: string,
  from: string,
  to: string
): Promise<PluggyRawTransaction[]> {
  const params = new URLSearchParams({
    accountId,
  });
  if (from) params.set('dateFrom', from);
  if (to) params.set('dateTo', to);
  let nextUrl: string | null = `${PLUGGY_BASE_URL}/v2/transactions?${params.toString()}`;
  const seen = new Set<string>();
  const all: PluggyRawTransaction[] = [];
  let pages = 0;

  while (nextUrl && pages < MAX_PAGES) {
    if (seen.has(nextUrl)) break;
    seen.add(nextUrl);
    pages += 1;

    const res = await fetchJson(nextUrl, {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey },
    });

    if (pages === 1 && (res.status === 404 || res.status === 405 || res.status === 501)) {
      return fetchPluggyTransactionsLegacy(apiKey, accountId, from, to);
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error('Acesso negado ao buscar transações na Pluggy.');
    }
    if (!res.ok) {
      throw new Error(extractErrorMsg(res.data, `Erro ao buscar transações (HTTP ${res.status}).`));
    }

    const batch = Array.isArray(res.data?.results)
      ? (res.data.results as PluggyRawTransaction[])
      : [];
    all.push(...batch);
    nextUrl =
      typeof res.data?.next === 'string' ? resolveNextUrl(res.data.next) : null;
  }

  return all;
}

function formatAutoSourceLabel(source: ClassificationSource): string {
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

function isGenericInstitution(name?: string | null): boolean {
  const lower = stripAccentsLower(name ?? '');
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

function detectKnownBank(rawText: string): string | null {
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

function resolveInstitutionName(
  connectorName: string | null | undefined,
  account: PluggyAccountSummary,
  itemInstitution: string | null = null
): string | null {
  const rawName = [account.name, account.marketingName].filter(Boolean).join(' ').trim();
  const knownFromAccount = detectKnownBank(rawName);
  if (knownFromAccount) return knownFromAccount;

  if (itemInstitution && !isGenericInstitution(itemInstitution)) {
    return itemInstitution;
  }

  const fromConnector = typeof connectorName === 'string' ? connectorName.trim() : '';
  if (fromConnector && !isGenericInstitution(fromConnector)) {
    return detectKnownBank(fromConnector) || fromConnector;
  }

  const fallback = account.name?.trim() || '';
  if (fallback && !isGenericInstitution(fallback)) return fallback;

  const marketingFallback = account.marketingName?.trim() || '';
  if (marketingFallback && !isGenericInstitution(marketingFallback)) return marketingFallback;

  return fromConnector || null;
}

function resolveItemInstitution(
  connectorName: string | null | undefined,
  itemAccounts: PluggyAccountSummary[]
): string | null {
  const bankAccounts = itemAccounts.filter((acc) => acc.type.toUpperCase() !== 'CREDIT');
  for (const acc of [...bankAccounts, ...itemAccounts]) {
    const rawName = [acc.name, acc.marketingName].filter(Boolean).join(' ').trim();
    const known = detectKnownBank(rawName);
    if (known) return known;
  }
  for (const acc of bankAccounts) {
    const candidate = acc.name?.trim() || '';
    if (candidate && !isGenericInstitution(candidate)) return candidate;
  }
  const fromConnector = typeof connectorName === 'string' ? connectorName.trim() : '';
  if (fromConnector && !isGenericInstitution(fromConnector)) {
    return detectKnownBank(fromConnector) || fromConnector;
  }
  return null;
}

export async function testDevicePluggyConnection(): Promise<PluggyTestResult> {
  const cfg = await readStoredConfig();
  const clientId = (cfg.clientId ?? '').trim();
  const clientSecret = (cfg.clientSecret ?? '').trim();
  const itemIds = parseItemIds(cfg.itemId);
  if (!clientId || !clientSecret || itemIds.length === 0) {
    throw new Error('Preencha Client ID, Client Secret e Item ID antes de testar.');
  }

  const apiKey = await authenticateDevice(clientId, clientSecret);
  const items = [];
  const accountMap = new Map<string, PluggyAccountSummary>();
  for (const id of itemIds) {
    const [itemInfo, itemAccounts] = await Promise.all([
      fetchPluggyItem(apiKey, id),
      fetchPluggyAccounts(apiKey, id),
    ]);
    items.push(itemInfo);
    for (const acc of itemAccounts) {
      accountMap.set(acc.id, acc);
    }
  }
  const accounts = Array.from(accountMap.values());

  await updateConfigMeta({ accounts, lastError: null });
  return { ok: true, item: items[0], accounts };
}

export async function syncPluggyOnDevice(options?: {
  days?: number;
}): Promise<PluggySyncResult> {
  if (syncLock) {
    throw new Error('Já existe uma sincronização em andamento.');
  }

  const cfg = await readStoredConfig();
  const clientId = (cfg.clientId ?? '').trim();
  const clientSecret = (cfg.clientSecret ?? '').trim();
  const itemIds = parseItemIds(cfg.itemId);
  if (!clientId || !clientSecret || itemIds.length === 0) {
    throw new Error('Configure Client ID, Client Secret e Item ID antes de sincronizar.');
  }

  syncLock = true;
  const warnings: string[] = [];
  const classifiedBy: PluggySyncBreakdown = {
    rule: 0,
    history: 0,
    pluggy: 0,
    ai: 0,
    fallback: 0,
  };

  try {
    const apiKey = await authenticateDevice(clientId, clientSecret);
    const accountMap = new Map<string, PluggyAccountSummary>();
    const accountInstitutionMap = new Map<string, string | null>();
    for (const id of itemIds) {
      let connectorName: string | null = null;
      try {
        const itemInfo = await fetchPluggyItem(apiKey, id);
        connectorName = itemInfo.connectorName;
      } catch {
        connectorName = null;
      }
      const itemAccounts = await fetchPluggyAccounts(apiKey, id);
      const itemInstitution = resolveItemInstitution(connectorName, itemAccounts);
      for (const acc of itemAccounts) {
        accountMap.set(acc.id, acc);
        accountInstitutionMap.set(
          acc.id,
          resolveInstitutionName(connectorName, acc, itemInstitution)
        );
      }
    }
    const accounts = Array.from(accountMap.values());
    await updateConfigMeta({ accounts });

    const selectedSet = new Set(cfg.selectedAccountIds ?? []);
    const targetAccounts =
      selectedSet.size > 0
        ? accounts.filter((acc) => selectedSet.has(acc.id))
        : accounts;

    const days = parsePositiveInt(options?.days ?? cfg.syncDays, DEFAULT_SYNC_DAYS, 1, 365);
    const today = new Date();
    const fromDate = new Date(today.getTime() - days * 24 * 60 * 60 * 1000);
    const from = formatDateIso(fromDate);
    const to = formatDateIso(today);

    const dbData = await fetchAllDataForExport();
    const existingByExternalId = new Map(
      dbData.transactions
        .filter((tx) => typeof tx.external_id === 'string' && tx.external_id.length > 0)
        .map((tx) => [tx.external_id as string, tx])
    );
    const existingExternalIds = new Set(existingByExternalId.keys());

    const ignoreBill =
      cfg.ignoreCreditCardPayments !== undefined ? Boolean(cfg.ignoreCreditCardPayments) : true;
    const ignoreInternal =
      cfg.ignoreInternalTransfers !== undefined ? Boolean(cfg.ignoreInternalTransfers) : true;

    let fetched = 0;
    let skippedDuplicates = 0;
    let skippedFiltered = 0;
    let skippedInvalid = 0;

    interface Candidate {
      externalId: string;
      accountId: string;
      accountType: string;
      hasPaymentData: boolean;
      title: string;
      amount: number;
      type: TransactionType;
      date: string;
      isInstallment: boolean;
      installmentGroupId: string | null;
      installmentNumber: number | null;
      installmentTotal: number | null;
      accountLabel: string;
      institution: string | null;
      isRefund: boolean;
      rawDescription: string;
      merchantName: string;
      payerName: string;
      pluggyCategory: string;
      mcc: number | string | null;
    }

    const ownTaxNumbers = new Set(
      accounts.map((acc) => extractFullDocumentDigits(acc.taxNumber)).filter(Boolean)
    );
    const normalizedPool: Candidate[] = [];
    const seenExternalInPool = new Set<string>();

    for (const account of targetAccounts) {
      const rawTxs = await fetchPluggyTransactions(apiKey, account.id, from, to);
      fetched += rawTxs.length;
      const accountInstitution =
        accountInstitutionMap.get(account.id) ?? resolveInstitutionName(null, account);

      for (const rawTx of rawTxs) {
        if (!rawTx || rawTx.id === undefined || rawTx.id === null) {
          skippedInvalid += 1;
          continue;
        }
        const status = String(rawTx.status || '').toUpperCase();
        if (status === 'CANCELLED' || status === 'CANCELED') {
          skippedFiltered += 1;
          continue;
        }
        const rawAmount = Number(rawTx.amount);
        if (!Number.isFinite(rawAmount) || rawAmount === 0) {
          skippedInvalid += 1;
          continue;
        }
        const dateIso = String(rawTx.date || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
          skippedInvalid += 1;
          continue;
        }

        const rawDescription = [rawTx.description, rawTx.descriptionRaw].filter(Boolean).join(' ');
        const payerName =
          rawTx.paymentData?.payer?.name ||
          rawTx.paymentData?.receiver?.name ||
          rawTx.paymentData?.payerName ||
          '';
        const merchantName = rawTx.merchant?.name || rawTx.merchant?.businessName || '';
        const pluggyCategory = typeof rawTx.category === 'string' ? rawTx.category : '';
        const combinedNorm = normalizeText(
          [rawDescription, merchantName, payerName].filter(Boolean).join(' ')
        );
        const rawCombinedLower = stripAccentsLower(
          [rawDescription, merchantName, payerName].filter(Boolean).join(' ')
        );

        if (
          ignoreBill &&
          BILL_PAYMENT_PATTERNS.some((p) => combinedNorm.includes(p) || rawCombinedLower.includes(p))
        ) {
          skippedFiltered += 1;
          continue;
        }
        if (
          ignoreInternal &&
          (isInternalTransferText(combinedNorm, pluggyCategory) ||
            isInternalTransferText(rawCombinedLower, pluggyCategory))
        ) {
          skippedFiltered += 1;
          continue;
        }

        const accountType = String(account.type || 'BANK').toUpperCase();
        const txTypeRaw = String(rawTx.type || '').toUpperCase();
        let type: TransactionType = 'expense';
        let isRefund = false;
        if (accountType === 'CREDIT') {
          if (txTypeRaw === 'CREDIT' || (!txTypeRaw && rawAmount < 0)) {
            type = 'income';
            isRefund = true;
          }
        } else if (txTypeRaw === 'CREDIT' || (!txTypeRaw && rawAmount > 0)) {
          type = 'income';
        }

        const pd = rawTx.paymentData;
        const hasPaymentData = Boolean(pd && typeof pd === 'object');
        const payerDoc = extractFullDocumentDigits(pd?.payer?.documentNumber?.value);
        const receiverDoc = extractFullDocumentDigits(pd?.receiver?.documentNumber?.value);
        if (
          ignoreInternal &&
          accountType !== 'CREDIT' &&
          isSameOwnerByDocument(type, payerDoc, receiverDoc, ownTaxNumbers)
        ) {
          skippedFiltered += 1;
          continue;
        }

        const amount = round2(Math.abs(rawAmount));
        if (!(amount > 0)) {
          skippedInvalid += 1;
          continue;
        }

        const externalId = `pluggy:${String(rawTx.id)}`;
        if (seenExternalInPool.has(externalId)) {
          skippedDuplicates += 1;
          continue;
        }
        seenExternalInPool.add(externalId);

        const title = cleanTransactionTitle(rawTx);
        const cc = rawTx.creditCardMetadata;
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
          ? deterministicUuidFromKey(
              `pluggy-inst:${account.id}:${normalizeText(title)}:${purchaseDate}:${instTotal}`
            )
          : null;

        normalizedPool.push({
          externalId,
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
          institution: accountInstitution,
          isRefund,
          rawDescription,
          merchantName,
          payerName,
          pluggyCategory,
          mcc: cc?.payeeMCC ?? null,
        });
      }
    }

    const isTransferLike = (c: Candidate) => {
      if (c.hasPaymentData) return true;
      if (stripAccentsLower(c.pluggyCategory).includes('transfer')) return true;
      const rawLower = stripAccentsLower(c.rawDescription);
      return TRANSFER_HINT_PATTERNS.some((p) => rawLower.includes(p));
    };

    const internalPairIds = new Set<string>();
    if (ignoreInternal) {
      const bankItems = normalizedPool.filter((c) => c.accountType !== 'CREDIT');
      const expenses = bankItems.filter((c) => c.type === 'expense');
      const incomes = bankItems.filter((c) => c.type === 'income');
      const potentialPairs: { ei: number; ii: number; diff: number }[] = [];

      for (let ei = 0; ei < expenses.length; ei += 1) {
        const exp = expenses[ei];
        if (!isTransferLike(exp)) continue;
        for (let ii = 0; ii < incomes.length; ii += 1) {
          const inc = incomes[ii];
          if (exp.accountId === inc.accountId) continue;
          if (exp.amount !== inc.amount) continue;
          if (!isTransferLike(inc)) continue;
          const diff = dateDiffDays(exp.date, inc.date);
          if (diff <= 1) {
            potentialPairs.push({ ei, ii, diff });
          }
        }
      }

      potentialPairs.sort((a, b) => a.diff - b.diff);
      const usedExp = new Set<number>();
      const usedInc = new Set<number>();
      for (const pair of potentialPairs) {
        if (usedExp.has(pair.ei) || usedInc.has(pair.ii)) continue;
        usedExp.add(pair.ei);
        usedInc.add(pair.ii);
        internalPairIds.add(expenses[pair.ei].externalId);
        internalPairIds.add(incomes[pair.ii].externalId);
      }
    }

    const candidates: Candidate[] = [];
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
          await updateTransaction(existingTx.id, {
            institution: normalized.institution,
          });
        }
        skippedDuplicates += 1;
        continue;
      }
      existingExternalIds.add(normalized.externalId);
      candidates.push(normalized);
    }

    let imported = 0;
    if (candidates.length > 0) {
      const rules = await fetchDeviceClassifierRules();
      const geminiApiKey = (cfg.geminiApiKey ?? '').trim();
      const geminiConfig = geminiApiKey
        ? {
            apiKey: geminiApiKey,
            model: (cfg.geminiModel ?? '').trim() || DEFAULT_GEMINI_MODEL,
          }
        : null;

      const classified = await classifyTransactionsBatch({
        items: candidates.map((c) => ({
          key: c.externalId,
          title: c.title,
          rawDescription: c.rawDescription,
          merchantName: c.merchantName,
          payerName: c.payerName,
          pluggyCategory: c.pluggyCategory,
          mcc: c.mcc,
          type: c.type,
          amount: c.amount,
        })),
        categories: dbData.categories,
        existingTransactions: dbData.transactions,
        rules,
        geminiConfig,
      });

      warnings.push(...classified.warnings);
      for (const aiRule of classified.learnedAiRules) {
        try {
          await createDeviceClassifierRule(aiRule);
        } catch {
          // non-fatal
        }
      }

      const inserts: TransactionInsert[] = candidates.map((c) => {
        const decision = classified.results.get(c.externalId);
        const clsSource: ClassificationSource = decision?.source ?? 'fallback';
        classifiedBy[clsSource] += 1;

        const noteParts = [
          c.institution ? `${c.institution} · ${c.accountLabel}` : accountTag(c.accountLabel),
        ];
        if (c.isRefund) noteParts.push('Estorno cartão');
        if (clsSource === 'fallback') {
          noteParts.push('Revisar categoria');
        } else {
          noteParts.push(`Auto (${formatAutoSourceLabel(clsSource)})`);
        }

        return {
          title: c.title,
          amount: c.amount,
          type: c.type,
          category_id: decision?.categoryId || dbData.categories[0]?.id || '',
          date: c.date,
          is_installment: c.isInstallment,
          installment_group_id: c.installmentGroupId,
          installment_number: c.installmentNumber,
          installment_total: c.installmentTotal,
          notes: noteParts.join(' · '),
          external_id: c.externalId,
          institution: c.institution,
          source: 'pluggy',
          classification_source: clsSource,
        };
      });

      await createInstallmentTransactions(inserts);
      imported = inserts.length;
    }

    const syncedAt = new Date().toISOString();
    const summary: PluggySyncResult = {
      ok: true,
      fetched,
      imported,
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

    await updateConfigMeta({
      lastSyncAt: syncedAt,
      lastSyncSummary: summary,
      lastError: null,
    });
    return summary;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar com o Meu Pluggy.';
    await updateConfigMeta({ lastError: message });
    throw err;
  } finally {
    syncLock = false;
  }
}

function accountTag(label: string): string {
  return `Meu Pluggy · ${label}`;
}

export async function reclassifyOthersOnDevice(): Promise<ReclassifyResult> {
  const dbData = await fetchAllDataForExport();
  const outrosIds = new Set(
    dbData.categories
      .filter((c) => normalizeText(c.name) === 'outros')
      .map((c) => c.id)
  );
  const targets = dbData.transactions.filter((tx) => outrosIds.has(tx.category_id));
  const classifiedBy: PluggySyncBreakdown = {
    rule: 0,
    history: 0,
    pluggy: 0,
    ai: 0,
    fallback: 0,
  };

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
  const referenceHistory = dbData.transactions.filter((tx) => !targetIds.has(tx.id));
  const rules = await fetchDeviceClassifierRules();
  const cfg = await readStoredConfig();
  const geminiApiKey = (cfg.geminiApiKey ?? '').trim();
  const geminiConfig = geminiApiKey
    ? {
        apiKey: geminiApiKey,
        model: (cfg.geminiModel ?? '').trim() || DEFAULT_GEMINI_MODEL,
      }
    : null;

  const classified = await classifyTransactionsBatch({
    items: targets.map((tx) => ({
      key: tx.id,
      title: tx.title,
      rawDescription: tx.title,
      type: tx.type,
      amount: tx.amount,
    })),
    categories: dbData.categories,
    existingTransactions: referenceHistory,
    rules,
    geminiConfig,
  });

  for (const aiRule of classified.learnedAiRules) {
    try {
      await createDeviceClassifierRule(aiRule);
    } catch {
      // non-fatal
    }
  }

  let updatedCount = 0;
  for (const tx of targets) {
    const decision = classified.results.get(tx.id);
    if (!decision || !decision.categoryId || decision.categoryId === tx.category_id) {
      classifiedBy.fallback += 1;
      continue;
    }

    updatedCount += 1;
    classifiedBy[decision.source] += 1;

    let nextNotes = tx.notes;
    if (typeof nextNotes === 'string' && nextNotes.includes('Revisar categoria')) {
      nextNotes = nextNotes.replace(
        'Revisar categoria',
        `Auto (${formatAutoSourceLabel(decision.source)})`
      );
    }

    await updateTransaction(tx.id, {
      category_id: decision.categoryId,
      notes: nextNotes,
      classification_source: decision.source,
    });
  }

  return {
    ok: true,
    updatedCount,
    totalChecked: targets.length,
    classifiedBy,
    warnings: classified.warnings,
  };
}
