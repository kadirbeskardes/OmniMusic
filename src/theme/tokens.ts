export const COLORS = {
  background: '#0B0D12',
  surface: '#141821',
  surfaceElevated: '#1C222E',
  border: '#252C3B',
  accent: '#F97316',
  accentMuted: 'rgba(249, 115, 22, 0.16)',
  textPrimary: '#F5F7FA',
  textSecondary: '#9AA4B2',
  textMuted: '#687385',
  success: '#22C55E',
  warning: '#F59E0B',
  error: '#EF4444',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const TYPOGRAPHY = {
  screenTitle: {
    fontSize: 26,
    fontWeight: '700' as const,
    lineHeight: 32,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '600' as const,
    lineHeight: 24,
  },
  body: {
    fontSize: 15,
    fontWeight: '400' as const,
    lineHeight: 22,
  },
  caption: {
    fontSize: 13,
    fontWeight: '500' as const,
    lineHeight: 18,
  },
} as const;

export const LAYOUT = {
  minTouchTarget: 48,
} as const;
