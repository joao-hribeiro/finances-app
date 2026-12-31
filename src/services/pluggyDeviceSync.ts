import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createInstallmentTransactions,
  createInvestment,
  createInvestmentMovement,
  fetchAllDataForExport,
  updateInvestment,
  updateTransaction,
} from '@/services/financeService';
import type {
  ClassificationSource,
  InvestmentCategory,
  InvestmentMovementType,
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

function extractPluggyExternalIdFromNotes(notes?: string | null): string | null {
  if (typeof notes !== 'string') return null;
  const match = notes.match(/\[(pluggy(?:-inv-tx|-inv-init|-inv)?:[^\]]+)\]/);
  return match ? match[1] : null;
}

interface PluggyNormalizedInvestment {
  id: string;
  itemId: string;
  name: string;
  code: string | null;
  type: string;
  subtype: string | null;
  institutionName: string | null;
  balance: number;
  amountOriginal: number | null;
  rate: number | null;
  rateType: string | null;
  dueDate: string | null;
  issueDate: string | null;
  status: string;
}

function mapPluggyInvestmentCategory(pluggyInv: PluggyNormalizedInvestment): InvestmentCategory {
  const type = pluggyInv.type.toUpperCase();
  const subtype = (pluggyInv.subtype ?? '').toUpperCase();
  const nameLower = stripAccentsLower(`${pluggyInv.name} ${pluggyInv.code ?? ''}`);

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

function formatPluggyInvestmentAssetName(pluggyInv: PluggyNormalizedInvestment): string {
  const rawName = pluggyInv.name.trim();
  const code = (pluggyInv.code ?? '').trim();
  if (code && rawName) {
    if (rawName.toUpperCase().includes(code.toUpperCase())) return rawName;
    if (code.length <= 10) return `${code} - ${rawName}`;
  }
  return rawName || code || 'Investimento';
}

function buildPluggyInvestmentAssetNotes(pluggyInv: PluggyNormalizedInvestment): string {
  const parts: string[] = [];
  if (pluggyInv.rate !== null) {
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

function classifyInvestmentMovement(
  combinedNorm: string,
  rawCombinedLower: string,
  pluggyCategory: string,
  txType: TransactionType
): { movementType: InvestmentMovementType; category: InvestmentCategory; assetName: string } | null {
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

  let movementType: InvestmentMovementType = txType === 'income' ? 'redemption' : 'contribution';
  if (matchesRedemptionText && !combinedNorm.includes('aplicacao')) {
    movementType = 'redemption';
  }

  const haystack = `${combinedNorm} ${rawCombinedLower}`;
  let category: InvestmentCategory = 'fixed_income';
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

function resolveNextUrl(nextValue: string, fallbackPath = '/v2/transactions'): string | null {
  const next = nextValue.trim();
  if (!next) return null;
  if (next.startsWith('http://') || next.startsWith('https://')) return next;
  if (next.startsWith('?')) return `${PLUGGY_BASE_URL}${fallbackPath}${next}`;
  if (next.startsWith('/')) return `${PLUGGY_BASE_URL}${next}`;
  return `${PLUGGY_BASE_URL}${fallbackPath}?${next}`;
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
      typeof res.data?.next === 'string'
        ? resolveNextUrl(res.data.next, '/v2/transactions')
        : null;
  }

  return all;
}

function normalizePluggyInvestment(
  raw: Record<string, unknown>,
  fallbackItemId: string
): PluggyNormalizedInvestment {
  const balanceRaw =
    typeof raw.balance === 'number' && Number.isFinite(raw.balance)
      ? raw.balance
      : typeof raw.amount === 'number' && Number.isFinite(raw.amount)
        ? raw.amount
        : 0;
  const amountOriginal =
    typeof raw.amountOriginal === 'number' && Number.isFinite(raw.amountOriginal)
      ? round2(raw.amountOriginal)
      : null;
  const institutionObj =
    raw.institution && typeof raw.institution === 'object'
      ? (raw.institution as { name?: unknown })
      : null;
  const instName =
    (typeof institutionObj?.name === 'string' && institutionObj.name.trim()) ||
    (typeof raw.issuer === 'string' && raw.issuer.trim()) ||
    null;
  const dueDate =
    typeof raw.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.dueDate)
      ? raw.dueDate.slice(0, 10)
      : null;
  const issueDate =
    typeof raw.issueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.issueDate)
      ? raw.issueDate.slice(0, 10)
      : typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.date)
        ? raw.date.slice(0, 10)
        : null;

  return {
    id: String(raw.id),
    itemId: String(raw.itemId || fallbackItemId),
    name: String(raw.name || raw.code || 'Investimento').trim(),
    code: typeof raw.code === 'string' && raw.code.trim() ? raw.code.trim() : null,
    type: String(raw.type || 'OTHER').toUpperCase(),
    subtype: typeof raw.subtype === 'string' ? raw.subtype.toUpperCase() : null,
    institutionName: instName,
    balance: Math.max(0, round2(balanceRaw)),
    amountOriginal,
    rate: typeof raw.rate === 'number' && Number.isFinite(raw.rate) ? raw.rate : null,
    rateType: typeof raw.rateType === 'string' && raw.rateType.trim() ? raw.rateType.trim() : null,
    dueDate,
    issueDate,
    status: String(raw.status || 'ACTIVE').toUpperCase(),
  };
}

async function fetchPluggyInvestmentsLegacy(
  apiKey: string,
  itemId: string
): Promise<PluggyNormalizedInvestment[]> {
  const all: PluggyNormalizedInvestment[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_PAGES) {
    const params = new URLSearchParams({
      itemId,
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    const res = await fetchJson(`${PLUGGY_BASE_URL}/investments?${params.toString()}`, {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey },
    });
    if (res.status === 404 || res.status === 403 || res.status === 405 || res.status === 501) {
      return [];
    }
    if (!res.ok) {
      throw new Error(extractErrorMsg(res.data, `Erro ao buscar investimentos (HTTP ${res.status}).`));
    }
    const batch = Array.isArray(res.data?.results) ? res.data.results : [];
    for (const item of batch) {
      if (item && typeof item === 'object') {
        all.push(normalizePluggyInvestment(item as Record<string, unknown>, itemId));
      }
    }
    const reported = Number(res.data?.totalPages);
    totalPages = Number.isFinite(reported) && reported >= 1 ? reported : page;
    page += 1;
  }

  return all;
}

async function fetchPluggyInvestments(
  apiKey: string,
  itemId: string
): Promise<PluggyNormalizedInvestment[]> {
  let nextUrl: string | null =
    `${PLUGGY_BASE_URL}/v2/investments?itemId=${encodeURIComponent(itemId)}`;
  const seen = new Set<string>();
  const all: PluggyNormalizedInvestment[] = [];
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
      return fetchPluggyInvestmentsLegacy(apiKey, itemId);
    }
    if (res.status === 403) {
      return [];
    }
    if (!res.ok) {
      throw new Error(extractErrorMsg(res.data, `Erro ao buscar investimentos (HTTP ${res.status}).`));
    }

    const batch = Array.isArray(res.data?.results) ? res.data.results : [];
    for (const item of batch) {
      if (item && typeof item === 'object') {
        all.push(normalizePluggyInvestment(item as Record<string, unknown>, itemId));
      }
    }
    nextUrl =
      typeof res.data?.next === 'string'
        ? resolveNextUrl(res.data.next, '/v2/investments')
        : null;
  }

  return all;
}

async function fetchPluggyInvestmentTransactionsLegacy(
  apiKey: string,
  investmentId: string,
  from: string,
  to: string
): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_PAGES) {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (from) params.set('from', from);
    if (to) params.set('to', to);

    const res = await fetchJson(
      `${PLUGGY_BASE_URL}/investments/${encodeURIComponent(investmentId)}/transactions?${params.toString()}`,
      {
        method: 'GET',
        headers: { 'X-API-KEY': apiKey },
      }
    );
    if (!res.ok) return [];
    const batch = Array.isArray(res.data?.results) ? res.data.results : [];
    for (const item of batch) {
      if (item && typeof item === 'object') {
        all.push(item as Record<string, unknown>);
      }
    }
    const reported = Number(res.data?.totalPages);
    totalPages = Number.isFinite(reported) && reported >= 1 ? reported : page;
    page += 1;
  }

  return all;
}

async function fetchPluggyInvestmentTransactions(
  apiKey: string,
  investmentId: string,
  from: string,
  to: string
): Promise<Record<string, unknown>[]> {
  const pathBase = `/v2/investments/${encodeURIComponent(investmentId)}/transactions`;
  const params = new URLSearchParams();
  if (from) params.set('dateFrom', from);
  if (to) params.set('dateTo', to);
  const qs = params.toString();

  let nextUrl: string | null = `${PLUGGY_BASE_URL}${pathBase}${qs ? `?${qs}` : ''}`;
  const seen = new Set<string>();
  const all: Record<string, unknown>[] = [];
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
      return fetchPluggyInvestmentTransactionsLegacy(apiKey, investmentId, from, to);
    }
    if (!res.ok) return [];

    const batch = Array.isArray(res.data?.results) ? res.data.results : [];
    for (const item of batch) {
      if (item && typeof item === 'object') {
        all.push(item as Record<string, unknown>);
      }
    }
    nextUrl =
      typeof res.data?.next === 'string'
        ? resolveNextUrl(res.data.next, pathBase)
        : null;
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
    const accountItemIdMap = new Map<string, string>();
    for (const id of itemIds) {
      const itemAccounts = await fetchPluggyAccounts(apiKey, id);
      for (const acc of itemAccounts) {
        accountMap.set(acc.id, acc);
        accountItemIdMap.set(acc.id, id);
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
    const existingExternalIds = new Set(
      dbData.transactions
        .map((tx) => tx.external_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    );
    const existingInvestmentExtIds = new Set(
      (dbData.investmentMovements ?? [])
        .map((m) => extractPluggyExternalIdFromNotes(m.notes))
        .filter((id): id is string => Boolean(id))
    );

    const ignoreBill =
      cfg.ignoreCreditCardPayments !== undefined ? Boolean(cfg.ignoreCreditCardPayments) : true;
    const ignoreInternal =
      cfg.ignoreInternalTransfers !== undefined ? Boolean(cfg.ignoreInternalTransfers) : true;

    let fetched = 0;
    let skippedDuplicates = 0;
    let skippedFiltered = 0;
    let skippedInvalid = 0;
    let syncedInvestmentAssets = 0;
    let importedInvestments = 0;

    // 1. Sincroniza posições reais via /v2/investments
    const knownAssets = [...(dbData.investments ?? [])];
    const movementAssetIds = new Set((dbData.investmentMovements ?? []).map((m) => m.investment_id));
    const itemsWithApiInvestments = new Set<string>();
    const apiMovementSignatures = new Set<string>();

    for (const itemId of itemIds) {
      let pluggyInvestments: PluggyNormalizedInvestment[] = [];
      try {
        pluggyInvestments = await fetchPluggyInvestments(apiKey, itemId);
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

        let asset = knownAssets.find(
          (i) => extractPluggyExternalIdFromNotes(i.notes) === marker
        );
        if (!asset) {
          asset = knownAssets.find(
            (i) =>
              !i.is_archived &&
              !extractPluggyExternalIdFromNotes(i.notes) &&
              normalizeText(i.name) === normDisplay
          );
        }

        const rawInvTxs = await fetchPluggyInvestmentTransactions(apiKey, pInv.id, from, to);
        const isClosedEmpty =
          pInv.status === 'TOTAL_WITHDRAWAL' &&
          pInv.balance === 0 &&
          rawInvTxs.length === 0;

        if (!asset && isClosedEmpty) {
          continue;
        }

        if (!asset) {
          asset = await createInvestment({
            name: displayName,
            category: mappedCategory,
            institution: pInv.institutionName || 'Instituição conectada',
            current_balance: pInv.balance,
            notes: buildPluggyInvestmentAssetNotes(pInv),
          });
          knownAssets.push(asset);
        } else {
          const nextNotes =
            extractPluggyExternalIdFromNotes(asset.notes) === marker
              ? asset.notes
              : asset.notes
                ? `${asset.notes} · [${marker}]`
                : buildPluggyInvestmentAssetNotes(pInv);
          const updated = await updateInvestment(asset.id, {
            current_balance: pInv.balance,
            institution: asset.institution || pInv.institutionName || undefined,
            category:
              asset.category === 'other' && mappedCategory !== 'other'
                ? mappedCategory
                : undefined,
            notes: nextNotes,
          });
          const idx = knownAssets.findIndex((a) => a.id === asset!.id);
          if (idx >= 0) knownAssets[idx] = updated;
          asset = updated;
        }
        syncedInvestmentAssets += 1;

        let importedForThisAsset = 0;
        for (const itx of rawInvTxs) {
          if (itx.id === undefined || itx.id === null) continue;
          const itxTypeRaw = String(itx.type || '').toUpperCase();
          if (itxTypeRaw !== 'BUY' && itxTypeRaw !== 'SELL') continue;

          const amountRaw = Number(itx.amount ?? itx.netAmount ?? itx.value);
          const amount = round2(Math.abs(amountRaw));
          if (!Number.isFinite(amount) || !(amount > 0)) continue;

          const dateIso = String(itx.tradeDate || itx.date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) continue;

          const movType: InvestmentMovementType =
            itxTypeRaw === 'SELL' ? 'redemption' : 'contribution';
          const extKey = `pluggy-inv-tx:${String(itx.id)}`;
          apiMovementSignatures.add(`${dateIso}|${movType}|${amount.toFixed(2)}`);

          if (existingInvestmentExtIds.has(extKey)) {
            skippedDuplicates += 1;
            continue;
          }
          existingInvestmentExtIds.add(extKey);

          const desc =
            String(itx.description || '').trim() ||
            (movType === 'contribution' ? 'Aplicação' : 'Resgate');
          await createInvestmentMovement(
            {
              investment_id: asset.id,
              type: movType,
              amount,
              date: dateIso,
              notes: `${desc} · Pluggy [${extKey}]`,
            },
            { syncBalance: false }
          );
          movementAssetIds.add(asset.id);
          importedInvestments += 1;
          importedForThisAsset += 1;
        }

        const initKey = `pluggy-inv-init:${pInv.id}`;
        if (
          importedForThisAsset === 0 &&
          !movementAssetIds.has(asset.id) &&
          pInv.amountOriginal !== null &&
          pInv.amountOriginal > 0 &&
          !existingInvestmentExtIds.has(initKey)
        ) {
          const initDate = pInv.issueDate || to;
          existingInvestmentExtIds.add(initKey);
          await createInvestmentMovement(
            {
              investment_id: asset.id,
              type: 'contribution',
              amount: pInv.amountOriginal,
              date: initDate,
              notes: `Valor aplicado inicial · Pluggy [${initKey}]`,
            },
            { syncBalance: false }
          );
          movementAssetIds.add(asset.id);
          importedInvestments += 1;
        }
      }
    }

    interface InvestmentCandidate {
      externalId: string;
      accountName: string;
      amount: number;
      date: string;
      movementType: InvestmentMovementType;
      category: InvestmentCategory;
      assetName: string;
      title: string;
      createdAt: string;
    }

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
    const investmentCandidates: InvestmentCandidate[] = [];
    const seenExternalInPool = new Set<string>();

    for (const account of targetAccounts) {
      const accountItemId = accountItemIdMap.get(account.id);
      const rawTxs = await fetchPluggyTransactions(apiKey, account.id, from, to);
      fetched += rawTxs.length;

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

        if (
          ignoreBill &&
          BILL_PAYMENT_PATTERNS.some((p) => combinedNorm.includes(p) || rawCombinedLower.includes(p))
        ) {
          skippedFiltered += 1;
          continue;
        }

        if (accountType !== 'CREDIT') {
          const investmentHit = classifyInvestmentMovement(
            combinedNorm,
            rawCombinedLower,
            pluggyCategory,
            type
          );
          if (investmentHit) {
            const invAmount = round2(Math.abs(rawAmount));
            if (!(invAmount > 0)) {
              skippedInvalid += 1;
              continue;
            }
            const sig = `${dateIso}|${investmentHit.movementType}|${invAmount.toFixed(2)}`;
            if (
              (accountItemId && itemsWithApiInvestments.has(accountItemId)) ||
              apiMovementSignatures.has(sig)
            ) {
              skippedFiltered += 1;
              continue;
            }
            const extId = `pluggy:${String(rawTx.id)}`;
            if (seenExternalInPool.has(extId) || existingInvestmentExtIds.has(extId)) {
              skippedDuplicates += 1;
              continue;
            }
            seenExternalInPool.add(extId);
            existingInvestmentExtIds.add(extId);
            investmentCandidates.push({
              externalId: extId,
              accountName: account.marketingName || account.name || 'Banco',
              amount: invAmount,
              date: dateIso,
              movementType: investmentHit.movementType,
              category: investmentHit.category,
              assetName: investmentHit.assetName,
              title: cleanTransactionTitle(rawTx),
              createdAt:
                typeof rawTx.date === 'string' && !Number.isNaN(Date.parse(rawTx.date))
                  ? new Date(rawTx.date).toISOString()
                  : `${dateIso}T12:00:00.000Z`,
            });
            continue;
          }
        }

        if (
          ignoreInternal &&
          (isInternalTransferText(combinedNorm, pluggyCategory) ||
            isInternalTransferText(rawCombinedLower, pluggyCategory))
        ) {
          skippedFiltered += 1;
          continue;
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

        const noteParts = [accountTag(c.accountLabel)];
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
          source: 'pluggy',
          classification_source: clsSource,
        };
      });

      await createInstallmentTransactions(inserts);
      imported = inserts.length;
    }

    if (investmentCandidates.length > 0) {
      investmentCandidates.sort((a, b) =>
        a.date !== b.date
          ? a.date.localeCompare(b.date)
          : a.createdAt.localeCompare(b.createdAt)
      );

      for (const invCand of investmentCandidates) {
        const targetNormName = normalizeText(invCand.assetName);
        let asset = knownAssets.find(
          (i) => !i.is_archived && normalizeText(i.name) === targetNormName
        );
        if (!asset) {
          asset = await createInvestment({
            name: invCand.assetName,
            category: invCand.category,
            institution: invCand.accountName || 'Banco',
            current_balance: 0,
            notes: 'Criado automaticamente pela sincronização Pluggy',
          });
          knownAssets.push(asset);
        }

        await createInvestmentMovement(
          {
            investment_id: asset.id,
            type: invCand.movementType,
            amount: invCand.amount,
            date: invCand.date,
            notes: `${invCand.title} · Auto [${invCand.externalId}]`,
          },
          { syncBalance: true }
        );
        importedInvestments += 1;
      }
    }

    const syncedAt = new Date().toISOString();
    const summary: PluggySyncResult = {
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
