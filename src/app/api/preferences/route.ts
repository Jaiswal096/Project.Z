import { NextRequest, NextResponse } from 'next/server';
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
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapRow(row: any): UserPreferencesDto {
  const surface = SURFACE_THEMES.includes(row?.surface_theme)
    ? (row.surface_theme as SurfaceTheme)
    : DEFAULT_USER_PREFERENCES.surfaceTheme;
  const accent = ACCENT_COLORS.includes(row?.accent_color)
    ? (row.accent_color as AccentColor)
    : DEFAULT_USER_PREFERENCES.accentColor;
  const density = DENSITIES.includes(row?.density)
    ? (row.density as UiDensity)
    : DEFAULT_USER_PREFERENCES.density;

  return {
    surfaceTheme: surface,
    accentColor: accent,
    density,
    onboardingDismissed: Boolean(row?.onboarding_dismissed)
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data, error } = await supabase
      .from('user_preferences')
      .select('surface_theme, accent_color, density, onboarding_dismissed')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      console.error('[GET /api/preferences] Supabase read error:', error);
      return NextResponse.json({ error: 'Unable to load preferences.' }, { status: 500 });
    }

    return NextResponse.json({
      preferences: data ? mapRow(data) : DEFAULT_USER_PREFERENCES
    });
  } catch (err) {
    console.error('[GET /api/preferences] Unexpected error:', err);
    return NextResponse.json({ error: 'Unable to load preferences.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
    }

    const patch: {
      user_id: string;
      surface_theme?: SurfaceTheme;
      accent_color?: AccentColor;
      density?: UiDensity;
      onboarding_dismissed?: boolean;
      updated_at: string;
    } = {
      user_id: user.id,
      updated_at: new Date().toISOString().slice(0, 19).replace('T', ' ')
    };

    if ('surfaceTheme' in body) {
      if (
        typeof body.surfaceTheme !== 'string' ||
        !SURFACE_THEMES.includes(body.surfaceTheme as SurfaceTheme)
      ) {
        return NextResponse.json({ error: 'Invalid surfaceTheme value.' }, { status: 400 });
      }
      patch.surface_theme = body.surfaceTheme as SurfaceTheme;
    }

    if ('accentColor' in body) {
      if (
        typeof body.accentColor !== 'string' ||
        !ACCENT_COLORS.includes(body.accentColor as AccentColor)
      ) {
        return NextResponse.json({ error: 'Invalid accentColor value.' }, { status: 400 });
      }
      patch.accent_color = body.accentColor as AccentColor;
    }

    if ('density' in body) {
      if (typeof body.density !== 'string' || !DENSITIES.includes(body.density as UiDensity)) {
        return NextResponse.json({ error: 'Invalid density value.' }, { status: 400 });
      }
      patch.density = body.density as UiDensity;
    }

    if ('onboardingDismissed' in body) {
      if (typeof body.onboardingDismissed !== 'boolean') {
        return NextResponse.json(
          { error: 'onboardingDismissed must be a boolean.' },
          { status: 400 }
        );
      }
      patch.onboarding_dismissed = body.onboardingDismissed;
    }

    const { data, error } = await supabase
      .from('user_preferences')
      .upsert(patch, { onConflict: 'user_id' })
      .select('surface_theme, accent_color, density, onboarding_dismissed')
      .single();

    if (error) {
      console.error('[PATCH /api/preferences] Supabase upsert error:', error);
      return NextResponse.json({ error: 'Unable to save preferences.' }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      preferences: mapRow(data)
    });
  } catch (err) {
    console.error('[PATCH /api/preferences] Unexpected error:', err);
    return NextResponse.json({ error: 'Unable to save preferences.' }, { status: 500 });
  }
}
