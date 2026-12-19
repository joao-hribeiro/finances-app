import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim();
const rawAnonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  if (value.includes('seu-projeto')) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValidKey(value: string): boolean {
  if (!value) return false;
  if (value.includes('sua-chave')) return false;
  return value.length >= 16;
}

export const isSupabaseConfigured = isValidHttpUrl(rawUrl) && isValidKey(rawAnonKey);

export const supabaseUrlDisplay = isSupabaseConfigured ? rawUrl : '';

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null;
