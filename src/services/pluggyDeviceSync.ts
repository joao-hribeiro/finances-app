import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createInstallmentTransactions,
  fetchAllDataForExport,
  updateTransaction,
} from '@/services/financeService';
import { clearAuthCache } from '@/shared/pluggy/client.ts';
import {
  runPluggySyncEtl,
  testPluggyItemsConnection,
} from '@/shared/pluggy/pipeline.ts';
import {
  DEFAULT_SYNC_DAYS,
  maskItemIds,
  maskSecret,
  parseItemIds,
  parsePositiveInt,
} from '@/shared/pluggy/transform.ts';
import type { TransactionInsert } from '@/types/finance';
import type {
  PluggyAccountSummary,
  PluggyConfigPatch,
  PluggyStatusResponse,
  PluggySyncResult,
  PluggyTestResult,
} from '@/types/pluggy';

const PLUGGY_CONFIG_KEY = '@financeiro/pluggy-config-v1';

interface StoredPluggyConfig {
  clientId?: string;
  clientSecret?: string;
  itemId?: string;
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

let syncLock = false;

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

  const configured = Boolean(clientId && clientSecret && itemIds.length > 0);
  return {
    configured,
    configSource: configured || clientId || clientSecret || itemIds.length > 0 ? 'file' : 'none',
    hasClientId: Boolean(clientId),
    hasClientSecret: Boolean(clientSecret),
    hasItemId: itemIds.length > 0,
    clientIdHint: maskSecret(clientId),
    clientSecretHint: maskSecret(clientSecret),
    itemIdHint: maskItemIds(itemIds),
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
  clearAuthCache();
  return resolveStatus(next);
}

export async function testDevicePluggyConnection(): Promise<PluggyTestResult> {
  const cfg = await readStoredConfig();
  const clientId = (cfg.clientId ?? '').trim();
  const clientSecret = (cfg.clientSecret ?? '').trim();
  const itemIds = parseItemIds(cfg.itemId);
  if (!clientId || !clientSecret || itemIds.length === 0) {
    throw new Error('Preencha Client ID, Client Secret e Item ID antes de testar.');
  }

  const result = await testPluggyItemsConnection({ clientId, clientSecret, itemIds });
  await updateConfigMeta({ accounts: result.accounts, lastError: null });
  return result;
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
  try {
    const dbData = await fetchAllDataForExport();

    const etl = await runPluggySyncEtl({
      clientId,
      clientSecret,
      itemIds,
      selectedAccountIds: cfg.selectedAccountIds,
      syncDays: options?.days ?? cfg.syncDays,
      ignoreCreditCardPayments: cfg.ignoreCreditCardPayments,
      ignoreInternalTransfers: cfg.ignoreInternalTransfers,
      categories: dbData.categories,
      existingTransactions: dbData.transactions,
      onAccountsLoaded: async (accounts) => {
        await updateConfigMeta({ accounts });
      },
    });

    for (const update of etl.backfillUpdates) {
      await updateTransaction(update.existingTx.id, {
        institution: update.institution,
      });
    }

    if (etl.createdRows.length > 0) {
      const inserts: TransactionInsert[] = etl.createdRows.map((row) => ({
        title: row.title,
        amount: row.amount,
        type: row.type,
        category_id: row.category_id,
        date: row.date,
        is_installment: row.is_installment,
        installment_group_id: row.installment_group_id,
        installment_number: row.installment_number,
        installment_total: row.installment_total,
        notes: row.notes,
        external_id: row.external_id,
        institution: row.institution,
        source: row.source,
        classification_source: row.classification_source,
      }));
      await createInstallmentTransactions(inserts);
    }

    await updateConfigMeta({
      lastSyncAt: etl.summary.syncedAt,
      lastSyncSummary: etl.summary,
      lastError: null,
    });
    return etl.summary;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar com o Meu Pluggy.';
    await updateConfigMeta({ lastError: message });
    throw err;
  } finally {
    syncLock = false;
  }
}
