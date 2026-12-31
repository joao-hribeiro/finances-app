import type { TransactionType } from '../../types/finance.ts';
import type { PluggyAccountSummary } from '../../types/pluggy.ts';
import type { PluggyRawTransactionLike } from './client.ts';

export type PluggyRawTransaction = PluggyRawTransactionLike;

export const DEFAULT_SYNC_DAYS = 90;

const SHORT_ACRONYMS = new Set([
  'pix',
  'bk',
  'ru',
  'ubr',
  'cdb',
  'rdb',
  'iof',
  'iptu',
  'ipva',
  'uci',
  'psn',
  'hbo',
  'tim',
  'ai',
  'mc',
  'kfc',
  's/a',
  'ltda',
  'me',
  'mei',
]);

const PAYMENT_PREFIX_PATTERNS = [
  /^transferencia enviada pelo pix\s*[-–—:|]*\s*/i,
  /^transferencia recebida pelo pix\s*[-–—:|]*\s*/i,
  /^reembolso recebido pelo pix\s*[-–—:|]*\s*/i,
  /^transferencia enviada\s*[-–—:|]+\s*/i,
  /^transferencia recebida\s*[-–—:|]+\s*/i,
  /^pix enviado\s*[-–—:|]*\s*/i,
  /^pix recebido\s*[-–—:|]*\s*/i,
  /^compra no debito\s*[-–—:|]*\s*/i,
  /^compra no credito\s*[-–—:|]*\s*/i,
  /^compra com cartao\s*[-–—:|]*\s*/i,
  /^via nupay\s*[-–—:|]+\s*/i,
  /^pagamento de boleto\s*[-–—:|]*\s*/i,
  /^pagamento efetuado\s*[-–—:|]*\s*/i,
  /^pag\*\s*/i,
  /^mp\*\s*/i,
  /^mercpago\*\s*/i,
  /^mercadopago\*\s*/i,
  /^picpay\*\s*/i,
  /^ifd\*\s*/i,
  /^dl\*\s*/i,
  /^ebw\*\s*/i,
  /^pg\*\s*/i,
  /^pay\*\s*/i,
  /^stone\*\s*/i,
  /^cielo\*\s*/i,
  /^sumup\*\s*/i,
  /^ton\*\s*/i,
  /^zp\*\s*/i,
];

export const BILL_PAYMENT_PATTERNS = [
  'pagamento de fatura',
  'pagamento da fatura',
  'pagamento recebido',
  'pagto fatura',
  'fatura cartao',
  'pagamento cartao',
  'pagamento efetuado fatura',
  'pag fatura',
];

export const INTERNAL_TRANSFER_PATTERNS = [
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

export const INTERNAL_TRANSFER_CATEGORY_PATTERNS = [
  'same person transfer',
  'internal transfer',
  'transferencia mesma titularidade',
  'transferencia entre contas proprias',
  'transferencia interna',
];

export const TRANSFER_HINT_PATTERNS = [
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

export const REFUND_PATTERNS = [
  'estorno',
  'reembolso',
  'devolucao',
  'chargeback',
  'compra cancelada',
  'estorno cartao',
];

export const REFUND_MAX_DIFF_DAYS = 30;

export interface NormalizedPluggyTransaction {
  skip: null;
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
  createdAt: string;
}

export type NormalizePluggyResult =
  | { skip: 'invalid' | 'filtered' }
  | NormalizedPluggyTransaction;

function stripAccents(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normalizeText(text?: string | null): string {
  if (!text) return '';
  let result = stripAccents(String(text)).toLowerCase().trim();

  for (let pass = 0; pass < 3; pass += 1) {
    const before = result;
    for (const pattern of PAYMENT_PREFIX_PATTERNS) {
      result = result.replace(pattern, '');
    }
    if (result === before) break;
  }

  return result
    .replace(/[*_|\\/;,()[\]{}"'`]+/g, ' ')
    .replace(/[-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toReadableTitle(text: string): string {
  const letters = text.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  const isAllUpper = letters.length >= 4 && letters === letters.toUpperCase();
  if (!isAllUpper) return text;

  const lowerWords = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'na', 'no', 'com', 'para']);
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((word, index) => {
      if (SHORT_ACRONYMS.has(word)) return word.toUpperCase();
      if (index > 0 && lowerWords.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function cleanTransactionTitle(rawTx: PluggyRawTransaction): string {
  const candidates = [
    rawTx?.merchant?.name,
    rawTx?.merchant?.businessName,
    rawTx?.description,
    rawTx?.descriptionRaw,
  ];

  let chosen = '';
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      chosen = candidate.trim();
      break;
    }
  }
  if (!chosen) return 'Lançamento';

  let cleaned = chosen;
  for (let pass = 0; pass < 3; pass += 1) {
    const before = cleaned;
    const stripped = stripAccents(cleaned);
    for (const pattern of PAYMENT_PREFIX_PATTERNS) {
      const m = stripped.match(pattern);
      if (m && m.index === 0) {
        cleaned = cleaned.slice(m[0].length).trim();
        break;
      }
    }
    if (cleaned === before) break;
  }

  cleaned = cleaned
    .replace(/[*|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–—:|\s]+|[-–—:|\s]+$/g, '')
    .replace(/^\d{2}\.\d{3}\.\d{3}\s+/, '')
    .trim();

  if (!cleaned) {
    cleaned = chosen.replace(/\s+/g, ' ').trim();
  }

  cleaned = toReadableTitle(cleaned);
  if (cleaned && /^[a-zà-ÿ]/.test(cleaned)) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  if (cleaned.length > 80) {
    cleaned = `${cleaned.slice(0, 77).trimEnd()}...`;
  }
  return cleaned;
}

export function round2(n: number): number {
  return Math.round(Number(n) * 100) / 100;
}

export function formatDateIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parsePositiveInt(
  val: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

export function maskSecret(value?: string | null): string | null {
  const str = String(value || '').trim();
  if (!str) return null;
  if (str.length <= 4) return '••••';
  return `••••${str.slice(-4)}`;
}

export function parseItemIds(raw?: string | string[] | null): string[] {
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

export function maskItemIds(raw?: string | string[] | null): string | null {
  const ids = parseItemIds(raw);
  if (ids.length === 0) return null;
  if (ids.length === 1) return maskSecret(ids[0]);
  return `${ids.length} itens (${ids.map((id) => maskSecret(id)).join(', ')})`;
}

/**
 * Pure-JS deterministic RFC-4122 v4-formatted UUID (works in Node & React Native).
 */
export function deterministicUuidFromKey(key: string): string {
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

export function stripAccentsLower(text?: string | null): string {
  return stripAccents(String(text || '')).toLowerCase().trim();
}

export function extractPayerName(rawTx: PluggyRawTransaction): string {
  const pd = rawTx?.paymentData;
  if (!pd || typeof pd !== 'object') return '';
  return pd.payer?.name || pd.receiver?.name || pd.payerName || '';
}

export function extractFullDocumentDigits(rawValue?: string | null): string {
  if (typeof rawValue !== 'string') return '';
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.includes('*')) return '';
  const digits = trimmed.replace(/\D/g, '');
  return digits.length === 11 || digits.length === 14 ? digits : '';
}

export function extractCounterpartyDocs(rawTx: PluggyRawTransaction): {
  payerDoc: string;
  receiverDoc: string;
  hasPaymentData: boolean;
} {
  const pd = rawTx?.paymentData;
  if (!pd || typeof pd !== 'object') {
    return { payerDoc: '', receiverDoc: '', hasPaymentData: false };
  }
  const payerDoc = extractFullDocumentDigits(pd.payer?.documentNumber?.value);
  const receiverDoc = extractFullDocumentDigits(pd.receiver?.documentNumber?.value);
  return { payerDoc, receiverDoc, hasPaymentData: true };
}

export function isBillPayment(text: string): boolean {
  return BILL_PAYMENT_PATTERNS.some((p) => text.includes(p));
}

export function isInternalTransfer(normText: string, rawCategory = ''): boolean {
  if (INTERNAL_TRANSFER_PATTERNS.some((p) => normText.includes(p))) return true;
  const catLower = stripAccentsLower(rawCategory);
  return Boolean(
    catLower && INTERNAL_TRANSFER_CATEGORY_PATTERNS.some((p) => catLower.includes(p))
  );
}

export function isSameOwnerByDocument(
  params: { type: TransactionType; payerDoc: string; receiverDoc: string },
  ownTaxNumbers: Set<string>
): boolean {
  const { type, payerDoc, receiverDoc } = params;
  if (payerDoc && receiverDoc && payerDoc === receiverDoc) return true;
  if (ownTaxNumbers.size === 0) return false;
  if (type === 'expense' && receiverDoc && ownTaxNumbers.has(receiverDoc)) return true;
  if (type === 'income' && payerDoc && ownTaxNumbers.has(payerDoc)) return true;
  return false;
}

export function isTransferLikeCandidate(candidate: NormalizedPluggyTransaction): boolean {
  if (candidate.hasPaymentData) return true;
  const catLower = stripAccentsLower(candidate.pluggyCategory);
  if (catLower.includes('transfer')) return true;
  const rawLower = stripAccentsLower(candidate.rawDescription);
  return TRANSFER_HINT_PATTERNS.some((p) => rawLower.includes(p));
}

export function dateDiffDays(aIso: string, bIso: string): number {
  const aMs = Date.parse(`${aIso}T00:00:00Z`);
  const bMs = Date.parse(`${bIso}T00:00:00Z`);
  if (Number.isNaN(aMs) || Number.isNaN(bMs)) return Infinity;
  return Math.abs(Math.round((aMs - bMs) / (24 * 60 * 60 * 1000)));
}

export function findInternalTransferPairExternalIds(
  pool: NormalizedPluggyTransaction[]
): Set<string> {
  const paired = new Set<string>();
  const bankItems = pool.filter((c) => c.accountType !== 'CREDIT');
  const expenses = bankItems.filter((c) => c.type === 'expense');
  const incomes = bankItems.filter((c) => c.type === 'income');

  const potentialPairs: { ei: number; ii: number; diff: number }[] = [];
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
  const usedExp = new Set<number>();
  const usedInc = new Set<number>();
  for (const pair of potentialPairs) {
    if (usedExp.has(pair.ei) || usedInc.has(pair.ii)) continue;
    usedExp.add(pair.ei);
    usedInc.add(pair.ii);
    paired.add(expenses[pair.ei].externalId);
    paired.add(incomes[pair.ii].externalId);
  }
  return paired;
}

export function isRefundCandidate(candidate: NormalizedPluggyTransaction): boolean {
  if (candidate.type !== 'income') return false;
  const textLower = stripAccentsLower(
    [candidate.title, candidate.rawDescription, candidate.pluggyCategory].filter(Boolean).join(' ')
  );
  if (isBillPayment(textLower)) return false;
  if (candidate.isRefund) return true;
  return REFUND_PATTERNS.some((p) => textLower.includes(p));
}

export function findRefundPairExternalIds(pool: NormalizedPluggyTransaction[]): Set<string> {
  const paired = new Set<string>();
  const refunds = pool.filter((c) => isRefundCandidate(c));
  const expenses = pool.filter((c) => c.type === 'expense');

  const potentialPairs: { ri: number; ei: number; diff: number }[] = [];
  for (let ri = 0; ri < refunds.length; ri += 1) {
    const ref = refunds[ri];
    const refMs = Date.parse(`${ref.date}T00:00:00Z`);
    if (Number.isNaN(refMs)) continue;

    for (let ei = 0; ei < expenses.length; ei += 1) {
      const exp = expenses[ei];
      if (exp.accountId !== ref.accountId) continue;
      if (Math.abs(exp.amount - ref.amount) >= 0.005) continue;
      const expMs = Date.parse(`${exp.date}T00:00:00Z`);
      if (Number.isNaN(expMs)) continue;
      const diff = Math.round((refMs - expMs) / (24 * 60 * 60 * 1000));
      if (diff >= 0 && diff <= REFUND_MAX_DIFF_DAYS) {
        potentialPairs.push({ ri, ei, diff });
      }
    }
  }

  potentialPairs.sort((a, b) => a.diff - b.diff);
  const usedRef = new Set<number>();
  const usedExp = new Set<number>();
  for (const pair of potentialPairs) {
    if (usedRef.has(pair.ri) || usedExp.has(pair.ei)) continue;
    usedRef.add(pair.ri);
    usedExp.add(pair.ei);
    paired.add(refunds[pair.ri].externalId);
    paired.add(expenses[pair.ei].externalId);
  }
  return paired;
}

export function isGenericInstitution(name?: string | null): boolean {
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

export function detectKnownBank(rawText?: string | null): string | null {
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

export function resolveInstitutionName(
  connectorName?: string | null,
  account?: Partial<PluggyAccountSummary> | null,
  itemInstitution: string | null = null
): string | null {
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

export function resolveItemInstitution(
  connectorName?: string | null,
  itemAccounts?: Partial<PluggyAccountSummary>[] | null
): string | null {
  const list = itemAccounts || [];
  const bankAccounts = list.filter((acc) => String(acc?.type || '').toUpperCase() !== 'CREDIT');
  for (const acc of [...bankAccounts, ...list]) {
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

export function normalizePluggyTransaction(
  rawTx: PluggyRawTransaction,
  account: PluggyAccountSummary,
  config: {
    ignoreCreditCardPayments?: boolean;
    ignoreInternalTransfers?: boolean;
  },
  ownTaxNumbers: Set<string> = new Set(),
  institution: string | null = null
): NormalizePluggyResult {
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
  const merchantName = rawTx.merchant?.name || rawTx.merchant?.businessName || '';
  const pluggyCategory = typeof rawTx.category === 'string' ? rawTx.category : '';
  const combinedNorm = normalizeText(
    [rawDescription, merchantName, payerName].filter(Boolean).join(' ')
  );
  const rawCombinedLower = stripAccentsLower(
    [rawDescription, merchantName, payerName].filter(Boolean).join(' ')
  );

  if (
    config.ignoreCreditCardPayments &&
    (isBillPayment(combinedNorm) || isBillPayment(rawCombinedLower))
  ) {
    return { skip: 'filtered' };
  }
  if (
    config.ignoreInternalTransfers &&
    (isInternalTransfer(combinedNorm, pluggyCategory) ||
      isInternalTransfer(rawCombinedLower, pluggyCategory))
  ) {
    return { skip: 'filtered' };
  }

  const accountType = String(account?.type || 'BANK').toUpperCase();
  const txTypeRaw = String(rawTx.type || '').toUpperCase();
  let type: TransactionType = 'expense';
  let isRefund = false;

  if (accountType === 'CREDIT') {
    if (txTypeRaw === 'CREDIT' || (!txTypeRaw && rawAmount < 0)) {
      type = 'income';
      isRefund = true;
    } else {
      type = 'expense';
    }
  } else if (txTypeRaw === 'CREDIT' || (!txTypeRaw && rawAmount > 0)) {
    type = 'income';
  } else {
    type = 'expense';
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
    ? deterministicUuidFromKey(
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
