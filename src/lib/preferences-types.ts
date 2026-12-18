export const SURFACE_THEMES = [
  'warm-editorial',
  'pure-crisp',
  'slate-dark',
  'midnight-obsidian'
] as const;
export type SurfaceTheme = (typeof SURFACE_THEMES)[number];

export const ACCENT_COLORS = ['emerald', 'cobalt', 'amber', 'violet', 'rose'] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];

export const DENSITIES = ['comfortable', 'compact'] as const;
export type UiDensity = (typeof DENSITIES)[number];

export interface UserPreferencesDto {
  surfaceTheme: SurfaceTheme;
  accentColor: AccentColor;
  density: UiDensity;
  onboardingDismissed: boolean;
}

export const DEFAULT_USER_PREFERENCES: UserPreferencesDto = {
  surfaceTheme: 'warm-editorial',
  accentColor: 'emerald',
  density: 'comfortable',
  onboardingDismissed: false
};
