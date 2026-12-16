import { NextRequest, NextResponse } from 'next/server';
import { getWatcherRepository } from '@/lib/db/watchers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const repo = getWatcherRepository();
    const refreshed = await repo.refreshRuleMatchCount(id);
    if (!refreshed) {
      return NextResponse.json({ error: 'Watcher rule not found.' }, { status: 404 });
    }
    return NextResponse.json(refreshed);
  } catch (error) {
    console.error('[GET /api/watchers/[id]] Error:', error);
    return NextResponse.json({ error: 'Failed to evaluate watcher rule.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as { isActive?: boolean } | null;
    if (!body || typeof body.isActive !== 'boolean') {
      return NextResponse.json({ error: 'Provide boolean "isActive".' }, { status: 400 });
    }

    const repo = getWatcherRepository();
    const updated = await repo.toggleRule(id, body.isActive);
    if (!updated) {
      return NextResponse.json({ error: 'Watcher rule not found.' }, { status: 404 });
    }
    return NextResponse.json({ rule: updated });
  } catch (error) {
    console.error('[PATCH /api/watchers/[id]] Error:', error);
    return NextResponse.json({ error: 'Failed to update watcher rule.' }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const repo = getWatcherRepository();
    const deleted = await repo.deleteRule(id);
    if (!deleted) {
      return NextResponse.json({ error: 'Watcher rule not found.' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('[DELETE /api/watchers/[id]] Error:', error);
    return NextResponse.json({ error: 'Failed to delete watcher rule.' }, { status: 500 });
  }
}
