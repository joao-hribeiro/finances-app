import type { TransactionType } from './finance';

export interface PluggyAccountSummary {
  id: string;
  type: string;
  subtype: string | null;
  name: string;
  marketingName: string | null;
  number: string | null;
  balance: number | null;
  currencyCode: string;
  taxNumber?: string | null;
  owner?: string | null;
}

export interface PluggySyncBreakdown {
  rule: number;
  history: number;
  pluggy: number;
  ai: number;
  fallback: number;
}

export interface PluggySyncResult {
  ok: boolean;
  fetched: number;
  imported: number;
  importedInvestments?: number;
  syncedInvestmentAssets?: number;
  skippedDuplicates: number;
  skippedFiltered: number;
  skippedInvalid: number;
  classifiedBy: PluggySyncBreakdown;
  warnings: string[];
  accountsProcessed: number;
  syncedAt: string;
  from: string;
  to: string;
}

export interface PluggyStatusResponse {
  configured: boolean;
  configSource: 'file' | 'env' | 'mixed' | 'none';
  hasClientId: boolean;
  hasClientSecret: boolean;
  hasItemId: boolean;
  hasGeminiKey: boolean;
  clientIdHint: string | null;
  clientSecretHint: string | null;
  itemIdHint: string | null;
  geminiKeyHint: string | null;
  geminiModel: string;
  autoSyncMinutes: number;
  syncDays: number;
  ignoreCreditCardPayments: boolean;
  ignoreInternalTransfers: boolean;
  selectedAccountIds: string[];
  accounts: PluggyAccountSummary[];
  lastSyncAt: string | null;
  lastSyncSummary: PluggySyncResult | null;
  lastError: string | null;
  syncInProgress: boolean;
}

export interface PluggyConfigPatch {
  clientId?: string;
  clientSecret?: string;
  clearClientSecret?: boolean;
  itemId?: string;
  geminiApiKey?: string;
  clearGeminiApiKey?: boolean;
  geminiModel?: string;
  autoSyncMinutes?: number;
  syncDays?: number;
  ignoreCreditCardPayments?: boolean;
  ignoreInternalTransfers?: boolean;
  selectedAccountIds?: string[];
}

export interface PluggyTestResult {
  ok: boolean;
  item: {
    id: string;
    status: string | null;
    executionStatus: string | null;
    connectorName: string | null;
    lastUpdatedAt: string | null;
  };
  accounts: PluggyAccountSummary[];
}

export type ClassifierRuleMatchType = 'contains' | 'exact' | 'regex';
export type ClassifierRuleSource = 'manual' | 'learned' | 'ai';

export interface ClassifierRule {
  id: string;
  pattern: string;
  matchType: ClassifierRuleMatchType;
  type: TransactionType;
  categoryName: string;
  source: ClassifierRuleSource;
  createdAt: string;
  updatedAt?: string;
}

export interface ReclassifyResult {
  ok: boolean;
  updatedCount: number;
  totalChecked: number;
  classifiedBy: PluggySyncBreakdown;
  warnings: string[];
}
