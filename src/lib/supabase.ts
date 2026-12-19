import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let activeClient: SupabaseClient | null = null;
let activeUrl = '';
let activeAnonKey = '';

const SUPABASE_CLIENT_OPTIONS = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

export function normalizeSupabaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function isValidSupabaseUrl(value: string): boolean {
  const normalized = normalizeSupabaseUrl(value);
  if (!normalized) return false;
  if (normalized.includes('seu-projeto')) return false;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidSupabaseKey(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes('sua-chave')) return false;
  return trimmed.length >= 16;
}

export function configureSupabaseClient(
  url: string,
  anonKey: string
): SupabaseClient | null {
  const normalizedUrl = normalizeSupabaseUrl(url);
  const trimmedKey = anonKey.trim();

  if (!isValidSupabaseUrl(normalizedUrl) || !isValidSupabaseKey(trimmedKey)) {
    return null;
  }

  if (activeClient && activeUrl === normalizedUrl && activeAnonKey === trimmedKey) {
    return activeClient;
  }

  activeClient = createClient(normalizedUrl, trimmedKey, SUPABASE_CLIENT_OPTIONS);
  activeUrl = normalizedUrl;
  activeAnonKey = trimmedKey;
  return activeClient;
}

export function clearSupabaseClient(): void {
  activeClient = null;
  activeUrl = '';
  activeAnonKey = '';
}

export function getSupabaseClient(): SupabaseClient | null {
  return activeClient;
}

export function isSupabaseConfigured(): boolean {
  return activeClient !== null;
}

export function getSupabaseUrlDisplay(): string {
  return activeClient ? activeUrl : '';
}

function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: string; message?: string };
  if (record.code === '42P01' || record.code === 'PGRST205') return true;
  if (
    typeof record.message === 'string' &&
    (record.message.includes('Could not find the table') ||
      (record.message.includes('relation') && record.message.includes('does not exist')))
  ) {
    return true;
  }
  return false;
}

export async function testSupabaseConnection(
  url: string,
  anonKey: string
): Promise<{ ok: true; schemaReady: boolean } | { ok: false; error: string }> {
  const normalizedUrl = normalizeSupabaseUrl(url);
  const trimmedKey = anonKey.trim();

  if (!isValidSupabaseUrl(normalizedUrl)) {
    return {
      ok: false,
      error: 'Informe uma URL válida do projeto Supabase (ex.: https://xxxx.supabase.co).',
    };
  }

  if (!isValidSupabaseKey(trimmedKey)) {
    return {
      ok: false,
      error: 'Informe uma chave anon/publishable válida do Supabase.',
    };
  }

  try {
    const tempClient = createClient(normalizedUrl, trimmedKey, SUPABASE_CLIENT_OPTIONS);
    const { error } = await tempClient
      .from('categories')
      .select('id', { head: true, count: 'exact' })
      .limit(1);

    if (!error) {
      return { ok: true, schemaReady: true };
    }

    if (isMissingSchemaError(error)) {
      return { ok: true, schemaReady: false };
    }

    const message =
      typeof error.message === 'string' && error.message.trim()
        ? error.message.trim()
        : 'Falha ao validar a conexão com o Supabase.';
    return { ok: false, error: message };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? `Não foi possível conectar ao Supabase: ${err.message}`
          : 'Não foi possível conectar ao Supabase. Verifique a URL e a chave.',
    };
  }
}
