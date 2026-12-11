import { auditCompanyUrl } from '@/features/prospects/api/data';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const auditSchema = z.object({
  url: z.string().trim().min(3, 'Enter a company domain or URL.')
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = auditSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid company URL.' },
        { status: 400 }
      );
    }

    const result = await auditCompanyUrl(parsed.data.url);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to audit company URL.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
