import crypto from 'node:crypto';

const DEFAULT_BASE_URL = 'https://api.pluggy.ai';
const AUTH_TTL_MS = 90 * 60 * 1000; // 90 minutes (Pluggy tokens expire at ~2h)
const MAX_PAGES = 30;
const PAGE_SIZE = 500;
const REQUEST_TIMEOUT_MS = 25000;

const authCache = new Map();

export function getPluggyBaseUrl(override) {
  const raw = override || process.env.PLUGGY_API_BASE_URL || DEFAULT_BASE_URL;
  return String(raw).replace(/\/+$/, '');
}

export function clearAuthCache() {
  authCache.clear();
}

function buildAuthCacheKey(baseUrl, clientId, clientSecret) {
  const secretHash = crypto.createHash('sha256').update(String(clientSecret)).digest('hex').slice(0, 12);
  return `${baseUrl}:${clientId}:${secretHash}`;
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Tempo esgotado ao comunicar com a API da Pluggy.');
    }
    throw new Error('Não foi possível conectar à API da Pluggy. Verifique sua internet.');
  } finally {
    clearTimeout(timeout);
  }

  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  return { ok: res.ok, status: res.status, data: json, rawText: text };
}

function extractApiErrorMessage(response, fallback) {
  if (response?.data && typeof response.data === 'object') {
    if (typeof response.data.message === 'string' && response.data.message.trim()) {
      return response.data.message.trim();
    }
    if (typeof response.data.error === 'string' && response.data.error.trim()) {
      return response.data.error.trim();
    }
  }
  return fallback;
}

export async function authenticate({ clientId, clientSecret, baseUrl }) {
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
      extractApiErrorMessage(res, `Falha ao autenticar na Pluggy (HTTP ${res.status}).`)
    );
  }

  const apiKey = res.data?.apiKey;
  if (!apiKey || typeof apiKey !== 'string') {
    throw new Error('Resposta de autenticação da Pluggy não retornou apiKey.');
  }

  authCache.set(cacheKey, {
    apiKey,
    expiresAt: Date.now() + AUTH_TTL_MS,
  });

  return apiKey;
}

export async function getItem(apiKey, itemId, baseUrl) {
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
      extractApiErrorMessage(res, `Erro ao consultar conexão na Pluggy (HTTP ${res.status}).`)
    );
  }

  const item = res.data || {};
  return {
    id: String(item.id || cleanItemId),
    status: item.status ? String(item.status) : null,
    executionStatus: item.executionStatus ? String(item.executionStatus) : null,
    connectorName: item.connector?.name ? String(item.connector.name) : null,
    lastUpdatedAt: item.lastUpdatedAt ? String(item.lastUpdatedAt) : null,
  };
}

export async function listAccounts(apiKey, itemId, baseUrl) {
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
      extractApiErrorMessage(res, `Erro ao listar contas na Pluggy (HTTP ${res.status}).`)
    );
  }

  const rawResults = Array.isArray(res.data?.results)
    ? res.data.results
    : Array.isArray(res.data)
      ? res.data
      : [];

  return rawResults.map((acc) => ({
    id: String(acc.id),
    type: String(acc.type || 'BANK').toUpperCase(),
    subtype: acc.subtype ? String(acc.subtype) : null,
    name: String(acc.name || acc.marketingName || 'Conta'),
    marketingName: acc.marketingName ? String(acc.marketingName) : null,
    number: acc.number ? String(acc.number) : null,
    balance:
      typeof acc.balance === 'number' && Number.isFinite(acc.balance) ? acc.balance : null,
    currencyCode: acc.currencyCode ? String(acc.currencyCode) : 'BRL',
    taxNumber: acc.taxNumber ? String(acc.taxNumber) : null,
    owner: acc.owner ? String(acc.owner) : null,
  }));
}

function resolveNextUrl(baseUrl, nextValue, fallbackPath = '/v2/transactions') {
  const next = String(nextValue || '').trim();
  if (!next) return null;
  if (next.startsWith('http://') || next.startsWith('https://')) {
    return next;
  }
  if (next.startsWith('?')) {
    return `${baseUrl}${fallbackPath}${next}`;
  }
  if (next.startsWith('/')) {
    return `${baseUrl}${next}`;
  }
  return `${baseUrl}${fallbackPath}?${next}`;
}

async function listTransactionsLegacy(apiKey, accountId, { from, to, baseUrl }) {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const all = [];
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

    const res = await fetchJson(`${resolvedBase}/transactions?${params.toString()}`, {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey },
    });

    if (!res.ok) {
      throw new Error(
        extractApiErrorMessage(
          res,
          `Erro ao buscar transações (v1) na Pluggy (HTTP ${res.status}).`
        )
      );
    }

    const batch = Array.isArray(res.data?.results) ? res.data.results : [];
    all.push(...batch);

    const reportedTotalPages = Number(res.data?.totalPages);
    totalPages = Number.isFinite(reportedTotalPages) && reportedTotalPages >= 1
      ? reportedTotalPages
      : page;
    page += 1;
  }

  return all;
}

export async function listTransactions(apiKey, accountId, { from, to, baseUrl } = {}) {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const initialParams = new URLSearchParams({
    accountId: String(accountId),
  });
  if (from) initialParams.set('dateFrom', from);
  if (to) initialParams.set('dateTo', to);

  let nextUrl = `${resolvedBase}/v2/transactions?${initialParams.toString()}`;
  const seenUrls = new Set();
  const all = [];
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
          res,
          `Erro ao buscar transações na Pluggy (HTTP ${res.status}).`
        )
      );
    }

    const batch = Array.isArray(res.data?.results) ? res.data.results : [];
    all.push(...batch);

    nextUrl = res.data?.next ? resolveNextUrl(resolvedBase, res.data.next, '/v2/transactions') : null;
  }

  return all;
}

function normalizePluggyInvestmentItem(inv, fallbackItemId) {
  const balanceRaw =
    typeof inv.balance === 'number' && Number.isFinite(inv.balance)
      ? inv.balance
      : typeof inv.amount === 'number' && Number.isFinite(inv.amount)
        ? inv.amount
        : 0;
  const amountOriginal =
    typeof inv.amountOriginal === 'number' && Number.isFinite(inv.amountOriginal)
      ? inv.amountOriginal
      : null;
  const amountProfit =
    typeof inv.amountProfit === 'number' && Number.isFinite(inv.amountProfit)
      ? inv.amountProfit
      : null;
  return {
    id: String(inv.id),
    itemId: String(inv.itemId || fallbackItemId),
    name: String(inv.name || inv.code || 'Investimento').trim(),
    code: inv.code ? String(inv.code).trim() : null,
    type: String(inv.type || 'OTHER').toUpperCase(),
    subtype: inv.subtype ? String(inv.subtype).toUpperCase() : null,
    institutionName:
      String(inv.institution?.name || inv.issuer || '').trim() || null,
    balance: Math.max(0, Math.round(balanceRaw * 100) / 100),
    amountOriginal: amountOriginal !== null ? Math.round(amountOriginal * 100) / 100 : null,
    amountProfit: amountProfit !== null ? Math.round(amountProfit * 100) / 100 : null,
    rate: typeof inv.rate === 'number' && Number.isFinite(inv.rate) ? inv.rate : null,
    rateType: inv.rateType ? String(inv.rateType).trim() : null,
    dueDate:
      typeof inv.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(inv.dueDate)
        ? inv.dueDate.slice(0, 10)
        : null,
    issueDate:
      typeof inv.issueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(inv.issueDate)
        ? inv.issueDate.slice(0, 10)
        : typeof inv.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(inv.date)
          ? inv.date.slice(0, 10)
          : null,
    status: String(inv.status || 'ACTIVE').toUpperCase(),
  };
}

async function listInvestmentsLegacy(apiKey, itemId, { baseUrl }) {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const all = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_PAGES) {
    const params = new URLSearchParams({
      itemId: String(itemId),
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });

    const res = await fetchJson(`${resolvedBase}/investments?${params.toString()}`, {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey },
    });

    if (res.status === 404 || res.status === 403 || res.status === 405 || res.status === 501) {
      return [];
    }
    if (!res.ok) {
      throw new Error(
        extractApiErrorMessage(
          res,
          `Erro ao buscar investimentos (v1) na Pluggy (HTTP ${res.status}).`
        )
      );
    }

    const batch = Array.isArray(res.data?.results)
      ? res.data.results
      : Array.isArray(res.data)
        ? res.data
        : [];
    all.push(...batch.map((inv) => normalizePluggyInvestmentItem(inv, itemId)));

    const reportedTotalPages = Number(res.data?.totalPages);
    totalPages =
      Number.isFinite(reportedTotalPages) && reportedTotalPages >= 1
        ? reportedTotalPages
        : page;
    page += 1;
  }

  return all;
}

export async function listInvestments(apiKey, itemId, { baseUrl } = {}) {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const cleanItemId = String(itemId || '').trim();
  if (!cleanItemId) return [];

  let nextUrl = `${resolvedBase}/v2/investments?itemId=${encodeURIComponent(cleanItemId)}`;
  const seenUrls = new Set();
  const all = [];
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
      return listInvestmentsLegacy(apiKey, cleanItemId, { baseUrl: resolvedBase });
    }
    if (res.status === 403) {
      return [];
    }
    if (!res.ok) {
      throw new Error(
        extractApiErrorMessage(
          res,
          `Erro ao buscar investimentos na Pluggy (HTTP ${res.status}).`
        )
      );
    }

    const batch = Array.isArray(res.data?.results)
      ? res.data.results
      : Array.isArray(res.data)
        ? res.data
        : [];
    all.push(...batch.map((inv) => normalizePluggyInvestmentItem(inv, cleanItemId)));

    nextUrl = res.data?.next
      ? resolveNextUrl(resolvedBase, res.data.next, '/v2/investments')
      : null;
  }

  return all;
}

async function listInvestmentTransactionsLegacy(apiKey, investmentId, { from, to, baseUrl }) {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const all = [];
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
      `${resolvedBase}/investments/${encodeURIComponent(investmentId)}/transactions?${params.toString()}`,
      {
        method: 'GET',
        headers: { 'X-API-KEY': apiKey },
      }
    );

    if (res.status === 404 || res.status === 403 || res.status === 405 || res.status === 501) {
      return [];
    }
    if (!res.ok) {
      return [];
    }

    const batch = Array.isArray(res.data?.results) ? res.data.results : [];
    all.push(...batch);

    const reportedTotalPages = Number(res.data?.totalPages);
    totalPages =
      Number.isFinite(reportedTotalPages) && reportedTotalPages >= 1
        ? reportedTotalPages
        : page;
    page += 1;
  }

  return all;
}

export async function listInvestmentTransactions(apiKey, investmentId, { from, to, baseUrl } = {}) {
  const resolvedBase = getPluggyBaseUrl(baseUrl);
  const cleanId = String(investmentId || '').trim();
  if (!cleanId) return [];

  const pathBase = `/v2/investments/${encodeURIComponent(cleanId)}/transactions`;
  const initialParams = new URLSearchParams();
  if (from) initialParams.set('dateFrom', from);
  if (to) initialParams.set('dateTo', to);
  const qs = initialParams.toString();

  let nextUrl = `${resolvedBase}${pathBase}${qs ? `?${qs}` : ''}`;
  const seenUrls = new Set();
  const all = [];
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
      return listInvestmentTransactionsLegacy(apiKey, cleanId, {
        from,
        to,
        baseUrl: resolvedBase,
      });
    }
    if (res.status === 403 || !res.ok) {
      return [];
    }

    const batch = Array.isArray(res.data?.results) ? res.data.results : [];
    all.push(...batch);

    nextUrl = res.data?.next ? resolveNextUrl(resolvedBase, res.data.next, pathBase) : null;
  }

  return all;
}
