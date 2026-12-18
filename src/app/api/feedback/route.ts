import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient, getActiveWorkspaceContext } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_CATEGORIES = new Set(['bug', 'feature', 'data_quality', 'general']);

export async function POST(request: NextRequest) {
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
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const categoryRaw = typeof body.category === 'string' ? body.category.trim() : 'general';
    const category = VALID_CATEGORIES.has(categoryRaw) ? categoryRaw : 'general';

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (message.length < 3 || message.length > 2000) {
      return NextResponse.json(
        { error: 'Feedback message must be between 3 and 2,000 characters.' },
        { status: 400 }
      );
    }

    const pagePath =
      typeof body.pagePath === 'string' && body.pagePath.trim().length > 0
        ? body.pagePath.trim().slice(0, 200)
        : null;

    const workspaceCtx = await getActiveWorkspaceContext();
    const workspaceId = workspaceCtx?.mode === 'authenticated' ? workspaceCtx.workspaceId : null;

    const { error } = await supabase.from('user_feedback').insert({
      workspace_id: workspaceId,
      user_id: user.id,
      category,
      message,
      page_path: pagePath
    });

    if (error) {
      console.error('[POST /api/feedback] Supabase insert error:', error);
      return NextResponse.json(
        { error: 'Unable to record feedback right now. Please try again.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[POST /api/feedback] Unexpected error:', err);
    return NextResponse.json({ error: 'Unable to record feedback right now.' }, { status: 500 });
  }
}
