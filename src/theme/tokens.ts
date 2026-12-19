import { Platform, type TextStyle } from 'react-native';

export const colors = {
  bg: '#FAFAFA',
  surface: '#FFFFFF',
  surfaceMuted: '#F3F4F6',
  surfaceSubtle: '#F9FAFB',
  border: '#E5E7EB',
  borderStrong: '#D1D5DB',
  textPrimary: '#111827',
  textSecondary: '#6B7280',
  textMuted: '#9CA3AF',
  primary: '#111827',
  primaryHover: '#1F2937',
  primaryText: '#FFFFFF',
  positive: '#15803D',
  positiveBg: '#F0FDF4',
  positiveBorder: '#BBF7D0',
  negative: '#B91C1C',
  negativeBg: '#FEF2F2',
  negativeBorder: '#FECACA',
  warning: '#92400E',
  warningBg: '#FFFBEB',
  warningBorder: '#FDE68A',
  chartScale: [
    '#111827',
    '#334155',
    '#475569',
    '#64748B',
    '#94A3B8',
    '#CBD5E1',
    '#E2E8F0',
  ],
  overlay: 'rgba(17, 24, 39, 0.42)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  full: 9999,
} as const;

export const tabularNumsStyle: TextStyle = {
  fontVariant: ['tabular-nums'],
};

export const webNoOutline: TextStyle =
  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : {};

export const layout = {
  maxContentWidth: 1080,
  sidebarWidth: 236,
  mobileTabHeight: 62,
} as const;
