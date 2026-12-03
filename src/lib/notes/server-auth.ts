import { createClient } from '@supabase/supabase-js';
import type { NextRequest } from 'next/server';
export async function authenticatedClient(request: NextRequest, purpose = 'generate notes') {
  const origin = request.headers.get('origin');
  if (origin) {
    try { if (new URL(origin).host !== request.headers.get('host')) throw new Error(); }
    catch { throw new Error('Origin not allowed.'); }
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Supabase is not configured.');
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) throw new Error(`Sign in to ${purpose}.`);
  const db = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new Error('Your session expired. Sign in again.');
  return { db, user: data.user };
}
