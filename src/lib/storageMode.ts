import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { StorageBackendType } from '@/types/finance';
import {
  clearSupabaseClient,
  configureSupabaseClient,
  isValidSupabaseKey,
  isValidSupabaseUrl,
  normalizeSupabaseUrl,
} from './supabase';

export const STORAGE_CONFIG_KEY = '@financeiro/storage-config-v1';

export interface StoredStorageConfig {
  mode: StorageBackendType;
  localApiUrl?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}

export interface StorageConfigSnapshot {
  backend: StorageBackendType;
  apiBaseUrl: string | null;
  supabaseUrl: string | null;
  hasSupabaseKey: boolean;
  supabaseKeyMasked: string | null;
  savedMode: StorageBackendType | null;
  savedLocalApiUrl: string | null;
  detectedWebLocalOrigin: string | null;
}

export interface SaveStorageConfigInput {
  mode: StorageBackendType;
  localApiUrl?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}

let detectedWebLocalOrigin: string | null = null;
let snapshot: StorageConfigSnapshot = {
  backend: 'local-device',
  apiBaseUrl: null,
  supabaseUrl: null,
  hasSupabaseKey: false,
  supabaseKeyMasked: null,
  savedMode: null,
  savedLocalApiUrl: null,
  detectedWebLocalOrigin: null,
};
let resolvePromise: Promise<StorageConfigSnapshot> | null = null;

export function normalizeHttpUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function isValidHttpUrl(value: string): boolean {
  const normalized = normalizeHttpUrl(value);
  if (!normalized) return false;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function maskSecret(value?: string | null): string | null {
  const str = String(value ?? '').trim();
  if (!str) return null;
  if (str.length <= 4) return '••••';
  return `••••${str.slice(-4)}`;
}

export async function probeLocalHealth(baseUrl: string): Promise<boolean> {
  const normalized = normalizeHttpUrl(baseUrl);
  if (!isValidHttpUrl(normalized)) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${normalized}/api/health`, {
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

export async function testLocalServerConnection(
  rawUrl: string
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const normalized = normalizeHttpUrl(rawUrl);
  if (!isValidHttpUrl(normalized)) {
    return {
      ok: false,
      error: 'Informe uma URL HTTP/HTTPS válida (ex.: http://192.168.0.10:3333).',
    };
  }
  const ok = await probeLocalHealth(normalized);
  if (!ok) {
    return {
      ok: false,
      error:
        'Não foi possível responder em /api/health. Verifique se o servidor local está rodando e acessível.',
    };
  }
  return { ok: true, url: normalized };
}

async function readStoredConfig(): Promise<StoredStorageConfig | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredStorageConfig>;
    if (
      parsed.mode !== 'local-device' &&
      parsed.mode !== 'local-server' &&
      parsed.mode !== 'supabase'
    ) {
      return null;
    }
    return {
      mode: parsed.mode,
      localApiUrl:
        typeof parsed.localApiUrl === 'string' && parsed.localApiUrl.trim()
          ? normalizeHttpUrl(parsed.localApiUrl)
          : undefined,
      supabaseUrl:
        typeof parsed.supabaseUrl === 'string' && parsed.supabaseUrl.trim()
          ? normalizeSupabaseUrl(parsed.supabaseUrl)
          : undefined,
      supabaseAnonKey:
        typeof parsed.supabaseAnonKey === 'string' && parsed.supabaseAnonKey.trim()
          ? parsed.supabaseAnonKey.trim()
          : undefined,
    };
  } catch {
    return null;
  }
}

function applyConfigToSnapshot(
  saved: StoredStorageConfig | null,
  webLocalOrigin: string | null
): StorageConfigSnapshot {
  const savedLocalApiUrl =
    saved?.localApiUrl && isValidHttpUrl(saved.localApiUrl) ? saved.localApiUrl : null;
  const savedSupabaseUrl =
    saved?.supabaseUrl && isValidSupabaseUrl(saved.supabaseUrl) ? saved.supabaseUrl : null;
  const savedSupabaseKey =
    saved?.supabaseAnonKey && isValidSupabaseKey(saved.supabaseAnonKey)
      ? saved.supabaseAnonKey
      : null;

  let backend: StorageBackendType = 'local-device';
  let apiBaseUrl: string | null = null;

  if (saved) {
    if (saved.mode === 'supabase' && savedSupabaseUrl && savedSupabaseKey) {
      const client = configureSupabaseClient(savedSupabaseUrl, savedSupabaseKey);
      if (client) {
        backend = 'supabase';
      } else {
        clearSupabaseClient();
        backend = 'local-device';
      }
    } else if (saved.mode === 'local-server' && (savedLocalApiUrl || webLocalOrigin)) {
      clearSupabaseClient();
      backend = 'local-server';
      apiBaseUrl = savedLocalApiUrl ?? webLocalOrigin;
    } else {
      clearSupabaseClient();
      backend = 'local-device';
    }
  } else {
    clearSupabaseClient();
    if (webLocalOrigin) {
      backend = 'local-server';
      apiBaseUrl = webLocalOrigin;
    } else {
      backend = 'local-device';
    }
  }

  return {
    backend,
    apiBaseUrl,
    supabaseUrl: savedSupabaseUrl,
    hasSupabaseKey: Boolean(savedSupabaseKey),
    supabaseKeyMasked: maskSecret(savedSupabaseKey),
    savedMode: saved?.mode ?? null,
    savedLocalApiUrl,
    detectedWebLocalOrigin: webLocalOrigin,
  };
}

export async function resolveStorageBackend(): Promise<StorageConfigSnapshot> {
  if (resolvePromise) return resolvePromise;

  resolvePromise = (async () => {
    let webOrigin: string | null = null;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
      const origin = normalizeHttpUrl(window.location.origin);
      const isLocalServer = await probeLocalHealth(origin);
      if (isLocalServer) {
        webOrigin = origin;
      }
    }
    detectedWebLocalOrigin = webOrigin;

    const saved = await readStoredConfig();
    snapshot = applyConfigToSnapshot(saved, webOrigin);
    return snapshot;
  })();

  return resolvePromise;
}

export async function saveStorageConfig(
  input: SaveStorageConfigInput
): Promise<StorageConfigSnapshot> {
  const existing = await readStoredConfig();

  const mergedLocalApiUrl =
    input.localApiUrl !== undefined
      ? input.localApiUrl.trim()
        ? normalizeHttpUrl(input.localApiUrl)
        : undefined
      : existing?.localApiUrl;

  const mergedSupabaseUrl =
    input.supabaseUrl !== undefined
      ? input.supabaseUrl.trim()
        ? normalizeSupabaseUrl(input.supabaseUrl)
        : undefined
      : existing?.supabaseUrl;

  const mergedSupabaseKey =
    input.supabaseAnonKey !== undefined
      ? input.supabaseAnonKey.trim()
        ? input.supabaseAnonKey.trim()
        : existing?.supabaseAnonKey
      : existing?.supabaseAnonKey;

  if (input.mode === 'local-server') {
    const targetUrl = mergedLocalApiUrl ?? detectedWebLocalOrigin;
    if (!targetUrl || !isValidHttpUrl(targetUrl)) {
      throw new Error(
        'Informe uma URL HTTP/HTTPS válida do servidor local (ex.: http://192.168.0.10:3333).'
      );
    }
  }

  if (input.mode === 'supabase') {
    if (!mergedSupabaseUrl || !isValidSupabaseUrl(mergedSupabaseUrl)) {
      throw new Error(
        'Informe uma URL válida do projeto Supabase (ex.: https://xxxx.supabase.co).'
      );
    }
    if (!mergedSupabaseKey || !isValidSupabaseKey(mergedSupabaseKey)) {
      throw new Error('Informe uma chave anon/publishable válida do Supabase.');
    }
  }

  const nextSaved: StoredStorageConfig = {
    mode: input.mode,
    localApiUrl:
      input.mode === 'local-server' && !mergedLocalApiUrl && detectedWebLocalOrigin
        ? detectedWebLocalOrigin
        : mergedLocalApiUrl,
    supabaseUrl: mergedSupabaseUrl,
    supabaseAnonKey: mergedSupabaseKey,
  };

  await AsyncStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(nextSaved));
  snapshot = applyConfigToSnapshot(nextSaved, detectedWebLocalOrigin);
  resolvePromise = Promise.resolve(snapshot);
  return snapshot;
}

export async function clearSavedStorageCredentials(): Promise<StorageConfigSnapshot> {
  await AsyncStorage.removeItem(STORAGE_CONFIG_KEY);
  clearSupabaseClient();
  snapshot = applyConfigToSnapshot(null, detectedWebLocalOrigin);
  resolvePromise = Promise.resolve(snapshot);
  return snapshot;
}

export function getActiveBackend(): StorageBackendType {
  return snapshot.backend;
}

export function getLocalApiBaseUrl(): string | null {
  return snapshot.apiBaseUrl;
}

export function getStorageConfigSnapshot(): StorageConfigSnapshot {
  return snapshot;
}
