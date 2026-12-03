import { NextRequest } from 'next/server';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { uuid } from '@/lib/chat/shared';
import { deletePersonalMaterial, MaterialRemovalError } from '@/lib/materials/server';

export const runtime = 'nodejs';
export async function DELETE(request: NextRequest, context: { params: Promise<{ materialId: string }> }) {
  try {
    const { db, user } = await authenticatedClient(request, 'remove uploaded materials');
    const { materialId } = await context.params;
    if (!uuid(materialId)) return Response.json({ error: 'Choose a valid material.' }, { status: 400 });
    return Response.json(await deletePersonalMaterial(db, user.id, materialId), { headers: { 'Cache-Control': 'no-store' } });
  } catch (failure) {
    const error = failure instanceof Error ? failure.message : 'Could not remove this material.';
    return Response.json({ error }, { status: failure instanceof MaterialRemovalError ? failure.status : /Sign in|session expired/.test(error) ? 401 : /Origin/.test(error) ? 403 : 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
