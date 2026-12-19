import { Platform } from 'react-native';
import { getActiveBackend, getLocalApiBaseUrl } from '@/lib/storageMode';
import type { TransactionType } from '@/types/finance';
import type {
  ClassifierRule,
  ClassifierRuleMatchType,
  PluggyConfigPatch,
  PluggyStatusResponse,
  PluggySyncResult,
  PluggyTestResult,
  ReclassifyResult,
} from '@/types/pluggy';
import {
  createDeviceClassifierRule,
  deleteDeviceClassifierRule,
  fetchDeviceClassifierRules,
  getDevicePluggyStatus,
  reclassifyOthersOnDevice,
  saveDevicePluggyConfig,
  syncPluggyOnDevice,
  testDevicePluggyConnection,
} from './pluggyDeviceSync';

export type PluggySyncMode = 'local-server' | 'on-device' | 'unsupported-web';

export function getPluggySyncMode(): PluggySyncMode {
  if (getActiveBackend() === 'local-server' && getLocalApiBaseUrl()) {
    return 'local-server';
  }
  if (Platform.OS !== 'web') {
    return 'on-device';
  }
  return 'unsupported-web';
}

function requireBaseUrl(): string {
  const url = getLocalApiBaseUrl();
  if (!url) {
    throw new Error('A sincronização via servidor local não está disponível.');
  }
  return url;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = requireBaseUrl();
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Erro HTTP ${res.status} no servidor local.`;
    throw new Error(message);
  }

  return data as T;
}

export async function fetchPluggyStatus(): Promise<PluggyStatusResponse> {
  if (getPluggySyncMode() === 'on-device') {
    return getDevicePluggyStatus();
  }
  return apiRequest<PluggyStatusResponse>('/api/pluggy/status', { method: 'GET' });
}

export async function savePluggyConfig(patch: PluggyConfigPatch): Promise<PluggyStatusResponse> {
  if (getPluggySyncMode() === 'on-device') {
    return saveDevicePluggyConfig(patch);
  }
  return apiRequest<PluggyStatusResponse>('/api/pluggy/config', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function testPluggyConnection(): Promise<PluggyTestResult> {
  if (getPluggySyncMode() === 'on-device') {
    return testDevicePluggyConnection();
  }
  return apiRequest<PluggyTestResult>('/api/pluggy/test', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function triggerPluggySync(options?: { days?: number }): Promise<PluggySyncResult> {
  if (getPluggySyncMode() === 'on-device') {
    return syncPluggyOnDevice(options);
  }
  return apiRequest<PluggySyncResult>('/api/pluggy/sync', {
    method: 'POST',
    body: JSON.stringify(options ?? {}),
  });
}

export async function fetchClassifierRules(): Promise<ClassifierRule[]> {
  if (getPluggySyncMode() === 'on-device') {
    return fetchDeviceClassifierRules();
  }
  const res = await apiRequest<{ rules: ClassifierRule[] }>('/api/classifier/rules', {
    method: 'GET',
  });
  return Array.isArray(res.rules) ? res.rules : [];
}

export async function createClassifierRule(input: {
  pattern: string;
  matchType?: ClassifierRuleMatchType;
  type: TransactionType;
  categoryName: string;
}): Promise<ClassifierRule> {
  if (getPluggySyncMode() === 'on-device') {
    return createDeviceClassifierRule({
      pattern: input.pattern,
      matchType: input.matchType ?? 'contains',
      type: input.type,
      categoryName: input.categoryName,
      source: 'manual',
    });
  }
  return apiRequest<ClassifierRule>('/api/classifier/rules', {
    method: 'POST',
    body: JSON.stringify({
      pattern: input.pattern,
      matchType: input.matchType ?? 'contains',
      type: input.type,
      categoryName: input.categoryName,
      source: 'manual',
    }),
  });
}

export async function deleteClassifierRule(id: string): Promise<void> {
  if (getPluggySyncMode() === 'on-device') {
    await deleteDeviceClassifierRule(id);
    return;
  }
  await apiRequest<{ ok: boolean }>(`/api/classifier/rules/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function reclassifyOthers(): Promise<ReclassifyResult> {
  if (getPluggySyncMode() === 'on-device') {
    return reclassifyOthersOnDevice();
  }
  return apiRequest<ReclassifyResult>('/api/classifier/reclassify', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
