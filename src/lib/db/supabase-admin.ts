import { createClient, type SupabaseClient } from '@supabase/supabase-js';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/db/supabase-admin.ts is strictly server-only.');
}

/* oxlint-disable eslint/no-underscore-dangle -- shares globalThis singleton handle convention across src/lib/db/* */
const globalForSupabase = globalThis as unknown as {
  __revIntelSupabaseAdmin?: SupabaseClient;
};

export function getSupabaseAdmin(): SupabaseClient {
  if (!globalForSupabase.__revIntelSupabaseAdmin) {
    const url = process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const secretKey =
      process.env.SUPABASE_SECRET_KEY?.trim() ||
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

    if (!url || !secretKey) {
      throw new Error(
        'Missing SUPABASE_URL or SUPABASE_SECRET_KEY in environment for DB_BACKEND=supabase.'
      );
    }

    globalForSupabase.__revIntelSupabaseAdmin = createClient(url, secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
  }

  return globalForSupabase.__revIntelSupabaseAdmin;
}
/* oxlint-enable eslint/no-underscore-dangle */
