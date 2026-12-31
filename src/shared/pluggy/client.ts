import type { PluggyAccountSummary } from '../../types/pluggy.ts';

const DEFAULT_BASE_URL = 'https://api.pluggy.ai';
const AUTH_TTL_MS = 90 * 60 * 1000; // 90 minutes (Pluggy tokens expire at ~2h)
const MAX_PAGES = 30;
const PAGE_SIZE = 500;
const REQUEST_TIMEOUT_MS = 25000;

export interface PluggyItemInfo {
  id: string;
  status: string | null;
  executionStatus: string | null;
  connectorName: string | null;
  lastUpdatedAt: string | null;
}

export interface PluggyRawTransactionLike {
  id?: string | number;
  date?: string;
  description?: string;
  descriptionRaw?: string;
  amount?: number;
  type?: string;
  status?: string;
  category?: string;
  merchant?: {
    name?: string;
    businessName?: string;
  } | null;
  paymentData?: {
    payer?: {
      name?: string;
      documentNumber?: { value?: string; type?: string } | null;
    };
    receiver?: {
      name?: string;
      documentNumber?: { value?: string; type?: string } | null;
    };
    payerName?: string;
  } | null;
  creditCardMetadata?: {
    installmentNumber?: number;
    totalInstallments?: number;
    purchaseDate?: string;
    payeeMCC?: number | string | null;
  } | null;
}

const authCache = new Map<string, { apiKey: string; expiresAt: number }>();

export function getPluggyBaseUrl(override?: string): string {
  const envBase =
    typeof process !== 'undefined' && process?.env ? process.env.PLUGGY_API_BASE_URL : undefined;
  const raw = override || envBase || DEFAULT_BASE_URL;
  return String(raw).replace(/\/+$/, '');
}

export function clearAuthCache(): void {
  authCache.clear();
}

function buildAuthCacheKey(baseUrl: string, clientId: string, clientSecret: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < clientSecret.length; i += 1) {
    h ^= clientSecret.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const secretTag = `${clientSecret.length}:${h.toString(16).padStart(8, '0')}`;
  return `${baseUrl}:${clientId}:${secretTag}`;
}

async function fetchJson(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null; rawText: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo esgotado ao comunicar com a API da Pluggy.');
    }
    throw new Error('Não foi possível conectar à API da Pluggy. Verifique sua internet.');
  } finally {
    clearTimeout(timeout);
  }

  const rawText = await res.text();
  let data: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = null;
    }
  }

  return { ok: res.ok, status: res.status, data, rawText };
}

function extractApiErrorMessage(
  data: Record<string, unknown> | null,
  fallback: string
): string {
  if (data) {
    if (typeof data.message === 'string' && data.message.trim()) {
      return data.message.trim();
    }
    if (typeof data.error === 'string' && data.error.trim()) {
      return data.error.trim();
    }
  }
  return fallback;
}

export async function authenticate({
  clientId,
  clientSecret,
  baseUrl,
}: {
  clientId: string;
  clientSecret: string;
  baseUrl?: string;
}): Promise<string> {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const id = String(clientId || '').trim();
  const secret = String(clientSecret || '').trim();

  if (!id || !secret) {
    throw new Error('Credenciais do Meu Pluggy incompletas (informe Client ID e Client Secret).');
  }

  const cacheKey = buildAuthCacheKey(resolvedBase, id, secret);
  const cached = authCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.apiKey;
  }

  const res = await fetchJson(`${resolvedBase}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: id, clientSecret: secret }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Client ID ou Client Secret inválidos na Pluggy.');
  }
  if (!res.ok) {
    throw new Error(
      extractApiErrorMessage(res.data, `Falha ao autenticar na Pluggy (HTTP ${res.status}).`)
    );
  }

  const apiKey = typeof res.data?.apiKey === 'string' ? res.data.apiKey : '';
  if (!apiKey) {
    throw new Error('Resposta de autenticação da Pluggy não retornou apiKey.');
  }

  authCache.set(cacheKey, {
    apiKey,
    expiresAt: Date.now() + AUTH_TTL_MS,
  });

  return apiKey;
}

export async function getItem(
  apiKey: string,
  itemId: string,
  baseUrl?: string
): Promise<PluggyItemInfo> {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const cleanItemId = String(itemId || '').trim();
  if (!cleanItemId) {
    throw new Error('PLUGGY_ITEM_ID não informado.');
  }

  const res = await fetchJson(`${resolvedBase}/items/${encodeURIComponent(cleanItemId)}`, {
    method: 'GET',
    headers: { 'X-API-KEY': apiKey },
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Acesso negado ao consultar o Item na Pluggy. Verifique suas credenciais.');
  }
  if (res.status === 404) {
    throw new Error('Item do Meu Pluggy não encontrado. Confira o PLUGGY_ITEM_ID no Dashboard.');
  }
  if (!res.ok) {
    throw new Error(
      extractApiErrorMessage(res.data, `Erro ao consultar conexão na Pluggy (HTTP ${res.status}).`)
    );
  }

  const item = res.data ?? {};
  const connector = item.connector as { name?: unknown } | undefined;
  return {
    id: item.id ? String(item.id) : cleanItemId,
    status: item.status ? String(item.status) : null,
    executionStatus: item.executionStatus ? String(item.executionStatus) : null,
    connectorName: typeof connector?.name === 'string' ? connector.name : null,
    lastUpdatedAt: item.lastUpdatedAt ? String(item.lastUpdatedAt) : null,
  };
}

export async function listAccounts(
  apiKey: string,
  itemId: string,
  baseUrl?: string
): Promise<PluggyAccountSummary[]> {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const cleanItemId = String(itemId || '').trim();
  if (!cleanItemId) {
    throw new Error('PLUGGY_ITEM_ID não informado.');
  }

  const url = `${resolvedBase}/accounts?itemId=${encodeURIComponent(cleanItemId)}`;
  const res = await fetchJson(url, {
    method: 'GET',
    headers: { 'X-API-KEY': apiKey },
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Acesso negado ao listar contas na Pluggy.');
  }
  if (!res.ok) {
    throw new Error(
      extractApiErrorMessage(res.data, `Erro ao listar contas na Pluggy (HTTP ${res.status}).`)
    );
  }

  const rawResults = Array.isArray(res.data?.results)
    ? res.data.results
    : Array.isArray(res.data)
      ? res.data
      : [];

  return rawResults.map((raw) => {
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

function resolveNextUrl(baseUrl: string, nextValue: string): string | null {
  const next = String(nextValue || '').trim();
  if (!next) return null;
  if (next.startsWith('http://') || next.startsWith('https://')) {
    return next;
  }
  if (next.startsWith('?')) {
    return `${baseUrl}/v2/transactions${next}`;
  }
  if (next.startsWith('/')) {
    return `${baseUrl}${next}`;
  }
  return `${baseUrl}/v2/transactions?${next}`;
}

async function listTransactionsLegacy(
  apiKey: string,
  accountId: string,
  { from, to, baseUrl }: { from?: string; to?: string; baseUrl: string }
): Promise<PluggyRawTransactionLike[]> {
  const all: PluggyRawTransactionLike[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_PAGES) {
    const params = new URLSearchParams({
      accountId: String(accountId),
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (from) params.set('from', from);
    if (to) params.set('to', to);

    const res = await fetchJson(`${baseUrl}/transactions?${params.toString()}`, {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey },
    });

    if (!res.ok) {
      throw new Error(
        extractApiErrorMessage(
          res.data,
          `Erro ao buscar transações (v1) na Pluggy (HTTP ${res.status}).`
        )
      );
    }

    const batch = Array.isArray(res.data?.results)
      ? (res.data.results as PluggyRawTransactionLike[])
      : [];
    all.push(...batch);

    const reportedTotalPages = Number(res.data?.totalPages);
    totalPages =
      Number.isFinite(reportedTotalPages) && reportedTotalPages >= 1 ? reportedTotalPages : page;
    page += 1;
  }

  return all;
}

export async function listTransactions(
  apiKey: string,
  accountId: string,
  { from, to, baseUrl }: { from?: string; to?: string; baseUrl?: string } = {}
): Promise<PluggyRawTransactionLike[]> {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const initialParams = new URLSearchParams({
    accountId: String(accountId),
  });
  if (from) initialParams.set('dateFrom', from);
  if (to) initialParams.set('dateTo', to);

  let nextUrl: string | null = `${resolvedBase}/v2/transactions?${initialParams.toString()}`;
  const seenUrls = new Set<string>();
  const all: PluggyRawTransactionLike[] = [];
  let pages = 0;

  while (nextUrl && pages < MAX_PAGES) {
    if (seenUrls.has(nextUrl)) break;
    seenUrls.add(nextUrl);
    pages += 1;

    const res = await fetchJson(nextUrl, {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey },
    });

    if (pages === 1 && (res.status === 404 || res.status === 405 || res.status === 501)) {
      return listTransactionsLegacy(apiKey, accountId, { from, to, baseUrl: resolvedBase });
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error('Acesso negado ao buscar transações na Pluggy.');
    }
    if (!res.ok) {
      throw new Error(
        extractApiErrorMessage(
          res.data,
          `Erro ao buscar transações na Pluggy (HTTP ${res.status}).`
        )
      );
    }

    const batch = Array.isArray(res.data?.results)
      ? (res.data.results as PluggyRawTransactionLike[])
      : [];
    all.push(...batch);

    nextUrl =
      typeof res.data?.next === 'string' ? resolveNextUrl(resolvedBase, res.data.next) : null;
  }

  return all;
}
