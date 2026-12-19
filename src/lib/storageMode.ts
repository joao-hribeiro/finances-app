import { Platform } from 'react-native';
import type { StorageBackendType } from '@/types/finance';
import { isSupabaseConfigured } from './supabase';

export interface ResolvedStorageConfig {
  backend: StorageBackendType;
  apiBaseUrl: string | null;
}

const rawForceMode = (process.env.EXPO_PUBLIC_STORAGE_MODE ?? '').trim().toLowerCase();
const rawLocalApiUrl = (process.env.EXPO_PUBLIC_LOCAL_API_URL ?? '').trim().replace(/\/+$/, '');

let resolvedConfig: ResolvedStorageConfig = {
  backend: isSupabaseConfigured && rawForceMode !== 'local' ? 'supabase' : 'local-device',
  apiBaseUrl: null,
};
let resolvePromise: Promise<ResolvedStorageConfig> | null = null;

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function probeLocalHealth(baseUrl: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean; engine?: string };
    return Boolean(body.ok && body.engine === 'financeiro-local');
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export async function resolveStorageBackend(): Promise<ResolvedStorageConfig> {
  if (resolvePromise) return resolvePromise;

  resolvePromise = (async () => {
    if (rawForceMode !== 'local' && isSupabaseConfigured) {
      resolvedConfig = { backend: 'supabase', apiBaseUrl: null };
      return resolvedConfig;
    }

    if (isValidHttpUrl(rawLocalApiUrl)) {
      resolvedConfig = { backend: 'local-server', apiBaseUrl: rawLocalApiUrl };
      return resolvedConfig;
    }

    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
      const origin = window.location.origin.replace(/\/+$/, '');
      const isLocalServer = await probeLocalHealth(origin);
      if (isLocalServer) {
        resolvedConfig = { backend: 'local-server', apiBaseUrl: origin };
        return resolvedConfig;
      }
    }

    resolvedConfig = { backend: 'local-device', apiBaseUrl: null };
    return resolvedConfig;
  })();

  return resolvePromise;
}

export function getActiveBackend(): StorageBackendType {
  return resolvedConfig.backend;
}

export function getLocalApiBaseUrl(): string | null {
  return resolvedConfig.apiBaseUrl;
}
