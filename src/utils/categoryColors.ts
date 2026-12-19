export const CATEGORY_COLOR_PALETTE = [
  '#2563EB', // Azul
  '#4F46E5', // Índigo
  '#7C3AED', // Violeta
  '#9333EA', // Roxo
  '#DB2777', // Rosa
  '#E11D48', // Carmesim
  '#EA580C', // Laranja
  '#D97706', // Âmbar
  '#CA8A04', // Dourado
  '#16A34A', // Verde
  '#059669', // Esmeralda
  '#0D9488', // Verde-água
  '#0891B2', // Ciano
  '#0284C7', // Celeste
  '#64748B', // Ardósia
  '#475569', // Grafite
] as const;

export const DEFAULT_CATEGORY_COLORS: Record<string, string> = {
  alimentação: '#EA580C',
  moradia: '#2563EB',
  transporte: '#0D9488',
  saúde: '#E11D48',
  lazer: '#7C3AED',
  assinaturas: '#4F46E5',
  educação: '#0284C7',
  compras: '#DB2777',
  salário: '#16A34A',
  freelance: '#059669',
  rendimentos: '#0D9488',
  outros: '#64748B',
};

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function isValidHexColor(value?: string | null): boolean {
  if (!value) return false;
  return HEX_COLOR_RE.test(value.trim());
}

export function normalizeHexColor(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (!HEX_COLOR_RE.test(candidate)) return null;
  return candidate.toUpperCase();
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function resolveCategoryColor(
  category: { name?: string; color?: string | null } | null | undefined,
  fallbackIndex = 0
): string {
  const normalized = normalizeHexColor(category?.color);
  if (normalized) return normalized;

  const key = category?.name?.trim().toLowerCase() ?? '';
  if (key && DEFAULT_CATEGORY_COLORS[key]) {
    return DEFAULT_CATEGORY_COLORS[key];
  }

  if (key) {
    return CATEGORY_COLOR_PALETTE[hashString(key) % CATEGORY_COLOR_PALETTE.length];
  }

  const idx = Math.abs(fallbackIndex) % CATEGORY_COLOR_PALETTE.length;
  return CATEGORY_COLOR_PALETTE[idx];
}

export function hexWithAlpha(hex: string, alphaHex: string): string {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return hex;
  return `${normalized}${alphaHex}`;
}
