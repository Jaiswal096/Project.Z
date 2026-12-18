'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  ACCENT_COLORS,
  DEFAULT_USER_PREFERENCES,
  DENSITIES,
  SURFACE_THEMES,
  type AccentColor,
  type SurfaceTheme,
  type UiDensity,
  type UserPreferencesDto
} from '@/lib/preferences-types';

export type { AccentColor, SurfaceTheme, UiDensity, UserPreferencesDto };
export { ACCENT_COLORS, DEFAULT_USER_PREFERENCES, DENSITIES, SURFACE_THEMES };

const STORAGE_KEY = 'sl_user_preferences_v1';

interface ThemePreferencesContextValue {
  preferences: UserPreferencesDto;
  hydrated: boolean;
  isAuthenticated: boolean;
  saving: boolean;
  updatePreferences: (
    patch: Partial<UserPreferencesDto>
  ) => Promise<{ ok: boolean; synced: boolean }>;
  resetPreferences: () => Promise<{ ok: boolean; synced: boolean }>;
}

const ThemePreferencesContext = createContext<ThemePreferencesContextValue | null>(null);

function sanitizePreferences(raw: unknown): UserPreferencesDto {
  if (!raw || typeof raw !== 'object') return DEFAULT_USER_PREFERENCES;
  const obj = raw as Record<string, unknown>;
  return {
    surfaceTheme: SURFACE_THEMES.includes(obj.surfaceTheme as SurfaceTheme)
      ? (obj.surfaceTheme as SurfaceTheme)
      : DEFAULT_USER_PREFERENCES.surfaceTheme,
    accentColor: ACCENT_COLORS.includes(obj.accentColor as AccentColor)
      ? (obj.accentColor as AccentColor)
      : DEFAULT_USER_PREFERENCES.accentColor,
    density: DENSITIES.includes(obj.density as UiDensity)
      ? (obj.density as UiDensity)
      : DEFAULT_USER_PREFERENCES.density,
    onboardingDismissed:
      typeof obj.onboardingDismissed === 'boolean'
        ? obj.onboardingDismissed
        : DEFAULT_USER_PREFERENCES.onboardingDismissed
  };
}

function applyDomPreferences(prefs: UserPreferencesDto) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-surface', prefs.surfaceTheme);
  root.setAttribute('data-accent', prefs.accentColor);
  root.setAttribute('data-density', prefs.density);
}

const prefListeners = new Set<() => void>();
let currentMemoryPrefs: UserPreferencesDto = DEFAULT_USER_PREFERENCES;
let loadedInitialStorage = false;

function subscribePrefs(listener: () => void): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

function getPrefsSnapshot(): UserPreferencesDto {
  if (!loadedInitialStorage && typeof window !== 'undefined') {
    loadedInitialStorage = true;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        currentMemoryPrefs = sanitizePreferences(JSON.parse(raw));
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return currentMemoryPrefs;
}

function getServerPrefsSnapshot(): UserPreferencesDto {
  return DEFAULT_USER_PREFERENCES;
}

function commitPreferences(next: UserPreferencesDto) {
  currentMemoryPrefs = next;
  loadedInitialStorage = true;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  applyDomPreferences(next);
  for (const listener of prefListeners) {
    listener();
  }
}

const noopSubscribe = () => () => {};

export function ThemePreferencesProvider({ children }: { children: ReactNode }) {
  const preferences = useSyncExternalStore(
    subscribePrefs,
    getPrefsSnapshot,
    getServerPrefsSnapshot
  );
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [saving, setSaving] = useState(false);

  const syncFromAccount = useCallback(async () => {
    try {
      const resp = await fetch('/api/preferences', { method: 'GET', cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json().catch(() => null)) as {
        preferences?: UserPreferencesDto;
      } | null;
      if (data?.preferences) {
        commitPreferences(sanitizePreferences(data.preferences));
      }
    } catch {
      // Keep local preferences when offline
    }
  }, []);

  useEffect(() => {
    applyDomPreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    try {
      const supabase = createSupabaseBrowserClient();
      void supabase.auth.getSession().then(({ data }) => {
        if (!active) return;
        const hasSession = Boolean(data.session?.user);
        setIsAuthenticated(hasSession);
        if (hasSession) {
          void syncFromAccount();
        }
      });

      const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        const hasSession = Boolean(session?.user);
        setIsAuthenticated(hasSession);
        if (hasSession) {
          void syncFromAccount();
        }
      });
      unsubscribe = () => listener.subscription.unsubscribe();
    } catch {
      // Supabase client env missing in static context; fallback remains local
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [syncFromAccount]);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferencesDto>): Promise<{ ok: boolean; synced: boolean }> => {
      const nextPrefs = sanitizePreferences({ ...currentMemoryPrefs, ...patch });
      commitPreferences(nextPrefs);

      if (!isAuthenticated) {
        return { ok: true, synced: false };
      }

      setSaving(true);
      try {
        const resp = await fetch('/api/preferences', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch)
        });
        if (resp.status === 401) {
          setIsAuthenticated(false);
          return { ok: true, synced: false };
        }
        if (!resp.ok) {
          return { ok: false, synced: false };
        }
        const data = (await resp.json().catch(() => null)) as {
          preferences?: UserPreferencesDto;
        } | null;
        if (data?.preferences) {
          commitPreferences(sanitizePreferences(data.preferences));
        }
        return { ok: true, synced: true };
      } catch {
        return { ok: false, synced: false };
      } finally {
        setSaving(false);
      }
    },
    [isAuthenticated]
  );

  const resetPreferences = useCallback(() => {
    return updatePreferences(DEFAULT_USER_PREFERENCES);
  }, [updatePreferences]);

  return (
    <ThemePreferencesContext
      value={{
        preferences,
        hydrated,
        isAuthenticated,
        saving,
        updatePreferences,
        resetPreferences
      }}
    >
      {children}
    </ThemePreferencesContext>
  );
}

export function useThemePreferences(): ThemePreferencesContextValue {
  const ctx = useContext(ThemePreferencesContext);
  if (!ctx) {
    throw new Error('useThemePreferences must be used within ThemePreferencesProvider.');
  }
  return ctx;
}
