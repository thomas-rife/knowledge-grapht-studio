import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatThread, SavedChatMessage } from '@/lib/types';
import { streamAI, type AIConnection } from '@/lib/ai/server';
import { buildChatContext } from './context';
import { budgetChat, chatHistory } from './tokens';
const scope = globalThis as typeof globalThis & { lecturnChatRuns?: Map<string, AbortController> };
export const activeChatRuns = scope.lecturnChatRuns ??= new Map<string, AbortController>();
export async function getThread(db: SupabaseClient, id: string): Promise<ChatThread> {
  const { data, error } = await db.from('chat_threads').select('*').eq('id', id).single();
  if (error || !data) throw new Error('Conversation not found.');
  return data;
}
export async function reconcileChat(db: SupabaseClient, threadId: string) {
  const { data, error } = await db.from('chat_messages').select('id,updated_at').eq('thread_id', threadId).in('status', ['pending','streaming']);
  if (error) throw new Error(error.message);
  for (const message of data) {
    if (activeChatRuns.has(message.id) || Date.now() - new Date(message.updated_at).getTime() < 45000) continue;
    const { error: updateError } = await db.from('chat_messages').update({ status: 'stopped', error: 'The local server restarted or the reply was interrupted. Partial text was preserved.' }).eq('id', message.id).in('status', ['pending','streaming']);
    if (updateError) throw new Error(updateError.message);
  }
}
export async function prepareChatReply(db: SupabaseClient, thread: ChatThread, sourceIds: string[], draft: string, signal: AbortSignal, connection: AIConnection, beforePosition?: number) {
  const prepared = await buildChatContext(db, thread, sourceIds, signal);
  let query = db.from('chat_messages').select('*').eq('thread_id', thread.id).order('position', { ascending: false }).limit(101);
  if (beforePosition) query = query.lt('position', beforePosition);
  const { data, error } = thread.id ? await query : { data: [] as SavedChatMessage[], error: null };
  if (error) throw new Error(error.message);
  const history = chatHistory((data as SavedChatMessage[]).slice(0, 100).reverse());
  const budget = await budgetChat(prepared.system, prepared.instructions, history, draft, connection);
  return { ...prepared, ...budget, olderMessages: data.length > 100 };
}
export type PreparedChatReply = Awaited<ReturnType<typeof prepareChatReply>>;
export async function runChatReply(db: SupabaseClient, thread: ChatThread, assistant: SavedChatMessage, prepared: PreparedChatReply, abort: AbortController, emit: (event: object) => void, connection: AIConnection) {
  let content = ''; let lastSave = 0; let context: SavedChatMessage['context'];
  async function save(status: SavedChatMessage['status'], error?: string) {
    const { data, error: failure } = await db.from('chat_messages').update({ content, status, context, error: error || null }).eq('id', assistant.id).select().single();
    if (failure) throw new Error(`Reply could not be saved: ${failure.message}`);
    return data as SavedChatMessage;
  }
  try {
    context = { sources: prepared.sources, system_version: 'provider-context-v2' };
    await save('streaming'); emit({ type: 'context', sources: prepared.sources, usage: prepared.usage });
    for await (const text of streamAI(connection, prepared.messages, abort.signal)) {
      content += text; emit({ type: 'delta', text });
      if (Date.now() - lastSave > 1000) { await save('streaming'); lastSave = Date.now(); }
    }
    if (abort.signal.aborted) throw abort.signal.reason;
    const saved = await save('complete');
    await db.from('chat_threads').update({ updated_at: new Date().toISOString() }).eq('id', thread.id);
    emit({ type: 'done', message: saved });
  } catch (error) {
    const stopped = abort.signal.aborted;
    const message = stopped ? undefined : (error as Error).message || 'AI connection failed.';
    try {
      const saved = await save(stopped ? 'stopped' : 'failed', message);
      emit({ type: stopped ? 'done' : 'error', message: saved, error: message });
    } catch (failure) { emit({ type: 'error', error: (failure as Error).message }); }
  } finally { activeChatRuns.delete(assistant.id); }
}
