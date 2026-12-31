import type {
  Category,
  ClassificationSource,
  Transaction,
  TransactionType,
} from '../../types/finance.ts';
import type {
  PluggyAccountSummary,
  PluggySyncBreakdown,
  PluggySyncResult,
} from '../../types/pluggy.ts';
import {
  authenticate,
  getItem,
  listAccounts,
  listTransactions,
  type PluggyItemInfo,
} from './client.ts';
import {
  DEFAULT_SYNC_DAYS,
  extractFullDocumentDigits,
  findInternalTransferPairExternalIds,
  findRefundPairExternalIds,
  formatDateIso,
  isGenericInstitution,
  normalizePluggyTransaction,
  normalizeText,
  parsePositiveInt,
  resolveInstitutionName,
  resolveItemInstitution,
  type NormalizedPluggyTransaction,
} from './transform.ts';

export interface PluggyPreparedRow {
  title: string;
  amount: number;
  type: TransactionType;
  category_id: string;
  date: string;
  is_installment: boolean;
  installment_group_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  notes: string;
  created_at: string;
  external_id: string;
  institution: string | null;
  source: 'pluggy';
  classification_source: ClassificationSource;
}

export interface PluggyBackfillUpdate {
  existingTx: Transaction;
  institution: string;
}

export interface PluggyEtlOutput {
  accounts: PluggyAccountSummary[];
  createdRows: PluggyPreparedRow[];
  backfillUpdates: PluggyBackfillUpdate[];
  summary: PluggySyncResult;
}

function getDefaultCategoryId(categories: Category[], type: TransactionType): string {
  const activeForType = categories.filter((c) => !c.is_archived && c.type === type);
  const outros = activeForType.find((c) => normalizeText(c.name) === 'outros');
  if (outros) return outros.id;
  return activeForType[0]?.id ?? categories[0]?.id ?? '';
}

export async function testPluggyItemsConnection(params: {
  clientId: string;
  clientSecret: string;
  itemIds: string[];
  baseUrl?: string;
}): Promise<{ ok: true; item: PluggyItemInfo; accounts: PluggyAccountSummary[] }> {
  const apiKey = await authenticate({
    clientId: params.clientId,
    clientSecret: params.clientSecret,
    baseUrl: params.baseUrl,
  });

  const items: PluggyItemInfo[] = [];
  const accountMap = new Map<string, PluggyAccountSummary>();
  for (const id of params.itemIds) {
    const [itemInfo, itemAccounts] = await Promise.all([
      getItem(apiKey, id, params.baseUrl),
      listAccounts(apiKey, id, params.baseUrl),
    ]);
    items.push(itemInfo);
    for (const acc of itemAccounts) {
      accountMap.set(acc.id, acc);
    }
  }

  return {
    ok: true,
    item: items[0],
    accounts: [...accountMap.values()],
  };
}

export async function fetchPluggyAccountsWithInstitutions(params: {
  apiKey: string;
  itemIds: string[];
  baseUrl?: string;
}): Promise<{
  accounts: PluggyAccountSummary[];
  accountInstitutionMap: Map<string, string | null>;
}> {
  const accountMap = new Map<string, PluggyAccountSummary>();
  const accountInstitutionMap = new Map<string, string | null>();

  for (const id of params.itemIds) {
    let connectorName: string | null = null;
    try {
      const itemInfo = await getItem(params.apiKey, id, params.baseUrl);
      connectorName = itemInfo.connectorName;
    } catch {
      connectorName = null;
    }
    const itemAccounts = await listAccounts(params.apiKey, id, params.baseUrl);
    const itemInstitution = resolveItemInstitution(connectorName, itemAccounts);
    for (const acc of itemAccounts) {
      accountMap.set(acc.id, acc);
      accountInstitutionMap.set(
        acc.id,
        resolveInstitutionName(connectorName, acc, itemInstitution)
      );
    }
  }

  return {
    accounts: [...accountMap.values()],
    accountInstitutionMap,
  };
}

export async function runPluggySyncEtl(params: {
  clientId: string;
  clientSecret: string;
  itemIds: string[];
  selectedAccountIds?: string[];
  syncDays?: number;
  ignoreCreditCardPayments?: boolean;
  ignoreInternalTransfers?: boolean;
  categories: Category[];
  existingTransactions: Transaction[];
  baseUrl?: string;
  onAccountsLoaded?: (accounts: PluggyAccountSummary[]) => Promise<void> | void;
}): Promise<PluggyEtlOutput> {
  const warnings: string[] = [];
  const classifiedBy: PluggySyncBreakdown = {
    rule: 0,
    history: 0,
    pluggy: 0,
    ai: 0,
    fallback: 0,
  };

  const apiKey = await authenticate({
    clientId: params.clientId,
    clientSecret: params.clientSecret,
    baseUrl: params.baseUrl,
  });

  const { accounts, accountInstitutionMap } = await fetchPluggyAccountsWithInstitutions({
    apiKey,
    itemIds: params.itemIds,
    baseUrl: params.baseUrl,
  });

  if (params.onAccountsLoaded) {
    await params.onAccountsLoaded(accounts);
  }

  const selectedSet = new Set(params.selectedAccountIds ?? []);
  const targetAccounts =
    selectedSet.size > 0 ? accounts.filter((acc) => selectedSet.has(acc.id)) : accounts;

  const days = parsePositiveInt(params.syncDays, DEFAULT_SYNC_DAYS, 1, 365);
  const today = new Date();
  const fromDate = new Date(today.getTime() - days * 24 * 60 * 60 * 1000);
  const from = formatDateIso(fromDate);
  const to = formatDateIso(today);

  const existingByExternalId = new Map<string, Transaction>();
  for (const tx of params.existingTransactions) {
    if (typeof tx.external_id === 'string' && tx.external_id.length > 0) {
      existingByExternalId.set(tx.external_id, tx);
    }
  }
  const existingExternalIds = new Set(existingByExternalId.keys());

  const ownTaxNumbers = new Set(
    accounts.map((acc) => extractFullDocumentDigits(acc.taxNumber)).filter(Boolean)
  );

  const ignoreBill =
    params.ignoreCreditCardPayments !== undefined ? Boolean(params.ignoreCreditCardPayments) : true;
  const ignoreInternal =
    params.ignoreInternalTransfers !== undefined ? Boolean(params.ignoreInternalTransfers) : true;

  let fetched = 0;
  let skippedDuplicates = 0;
  let skippedFiltered = 0;
  let skippedInvalid = 0;
  const normalizedPool: NormalizedPluggyTransaction[] = [];
  const seenExternalInPool = new Set<string>();

  for (const account of targetAccounts) {
    const rawTxs = await listTransactions(apiKey, account.id, {
      from,
      to,
      baseUrl: params.baseUrl,
    });
    fetched += rawTxs.length;
    const accountInstitution =
      accountInstitutionMap.get(account.id) ?? resolveInstitutionName(null, account);

    for (const rawTx of rawTxs) {
      const normalized = normalizePluggyTransaction(
        rawTx,
        account,
        {
          ignoreCreditCardPayments: ignoreBill,
          ignoreInternalTransfers: ignoreInternal,
        },
        ownTaxNumbers,
        accountInstitution
      );
      if (normalized.skip !== null) {
        if (normalized.skip === 'invalid') {
          skippedInvalid += 1;
        } else {
          skippedFiltered += 1;
        }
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

  const internalPairIds = ignoreInternal
    ? findInternalTransferPairExternalIds(normalizedPool)
    : new Set<string>();
  const refundPairIds = findRefundPairExternalIds(normalizedPool);

  const backfillUpdates: PluggyBackfillUpdate[] = [];
  const candidates: NormalizedPluggyTransaction[] = [];

  for (const normalized of normalizedPool) {
    if (internalPairIds.has(normalized.externalId) || refundPairIds.has(normalized.externalId)) {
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
        backfillUpdates.push({ existingTx, institution: normalized.institution });
      }
      skippedDuplicates += 1;
      continue;
    }
    existingExternalIds.add(normalized.externalId);
    candidates.push(normalized);
  }

  const createdRows: PluggyPreparedRow[] = candidates.map((c) => {
    classifiedBy.fallback += 1;

    const noteParts = [c.institution || 'Pluggy', c.accountLabel];
    if (c.isRefund) noteParts.push('Estorno cartão');
    noteParts.push('Revisar categoria');

    return {
      title: c.title,
      amount: c.amount,
      type: c.type,
      category_id: getDefaultCategoryId(params.categories, c.type),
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
      classification_source: 'fallback',
    };
  });

  const syncedAt = new Date().toISOString();
  const summary: PluggySyncResult = {
    ok: true,
    fetched,
    imported: createdRows.length,
    skippedDuplicates,
    backfilledInstitutions: backfillUpdates.length,
    skippedFiltered,
    skippedInvalid,
    classifiedBy,
    warnings,
    accountsProcessed: targetAccounts.length,
    syncedAt,
    from,
    to,
  };

  return {
    accounts,
    createdRows,
    backfillUpdates,
    summary,
  };
}
