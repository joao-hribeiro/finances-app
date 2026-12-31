import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { clearAuthCache } from '../src/shared/pluggy/client.ts';
import {
  runPluggySyncEtl,
  testPluggyItemsConnection,
} from '../src/shared/pluggy/pipeline.ts';
import {
  DEFAULT_SYNC_DAYS,
  maskItemIds,
  maskSecret,
  parseItemIds,
  parsePositiveInt,
} from '../src/shared/pluggy/transform.ts';

const CONFIG_FILENAME = 'pluggy-config.json';
const DEFAULT_AUTO_SYNC_MINUTES = 360;

export { maskSecret };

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

function nonEmpty(val) {
  if (typeof val !== 'string') return '';
  return val.trim();
}

export function loadPluggyConfig(dataDir) {
  const file = readRawConfigFile(dataDir);

  const fileClientId = nonEmpty(file.clientId);
  const fileClientSecret = nonEmpty(file.clientSecret);
  const fileItemId = nonEmpty(file.itemId);

  const envClientId = nonEmpty(process.env.PLUGGY_CLIENT_ID);
  const envClientSecret = nonEmpty(process.env.PLUGGY_CLIENT_SECRET);
  const envItemId = nonEmpty(process.env.PLUGGY_ITEM_ID);

  const clientId = fileClientId || envClientId;
  const clientSecret = fileClientSecret || envClientSecret;
  const itemId = fileItemId || envItemId;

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
  const autoSyncMinutes =
    Number.isFinite(autoSyncNum) && autoSyncNum >= 0
      ? Math.min(Math.round(autoSyncNum), 10080)
      : DEFAULT_AUTO_SYNC_MINUTES;

  const syncDaysRaw =
    file.syncDays !== undefined ? file.syncDays : process.env.PLUGGY_SYNC_DAYS;
  const syncDays = parsePositiveInt(syncDaysRaw, DEFAULT_SYNC_DAYS, 1, 365);

  const itemIds = parseItemIds(itemId);

  return {
    clientId,
    clientSecret,
    itemId: itemIds.join(', '),
    itemIds,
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
    lastSyncSummary:
      file.lastSyncSummary && typeof file.lastSyncSummary === 'object'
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
    clientIdHint: maskSecret(cfg.clientId),
    clientSecretHint: maskSecret(cfg.clientSecret),
    itemIdHint: maskItemIds(cfg.itemIds),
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

export async function testPluggyConnection({ dataDir, baseUrl } = {}) {
  const cfg = loadPluggyConfig(dataDir);
  if (!cfg.configured) {
    throw new Error('Configure Client ID, Client Secret e Item ID antes de testar a conexão.');
  }

  const result = await testPluggyItemsConnection({
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    itemIds: cfg.itemIds,
    baseUrl,
  });

  updateConfigMeta(dataDir, { accounts: result.accounts, lastError: null });
  return result;
}

export async function syncPluggyNow({
  db,
  dataDir,
  daysOverride,
  baseUrl,
} = {}) {
  const cfg = loadPluggyConfig(dataDir);
  if (!cfg.configured) {
    throw new Error('Meu Pluggy não está configurado. Preencha Client ID, Client Secret e Item ID.');
  }

  try {
    const etl = await runPluggySyncEtl({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      itemIds: cfg.itemIds,
      selectedAccountIds: cfg.selectedAccountIds,
      syncDays: daysOverride ?? cfg.syncDays,
      ignoreCreditCardPayments: cfg.ignoreCreditCardPayments,
      ignoreInternalTransfers: cfg.ignoreInternalTransfers,
      categories: db.categories || [],
      existingTransactions: db.transactions || [],
      baseUrl,
      onAccountsLoaded: (accounts) => {
        updateConfigMeta(dataDir, { accounts });
      },
    });

    for (const update of etl.backfillUpdates) {
      update.existingTx.institution = update.institution;
    }

    if (etl.createdRows.length > 0) {
      const withIds = etl.createdRows.map((row) => ({
        id: crypto.randomUUID(),
        ...row,
      }));
      db.transactions.push(...withIds);
      db.transactions.sort((a, b) =>
        a.date !== b.date
          ? b.date.localeCompare(a.date)
          : b.created_at.localeCompare(a.created_at)
      );
    }

    updateConfigMeta(dataDir, {
      lastSyncAt: etl.summary.syncedAt,
      lastSyncSummary: etl.summary,
      lastError: null,
    });

    return etl.summary;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar com o Meu Pluggy.';
    updateConfigMeta(dataDir, { lastError: message });
    throw err;
  }
}
