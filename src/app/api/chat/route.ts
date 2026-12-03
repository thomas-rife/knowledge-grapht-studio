import { after, NextRequest } from 'next/server';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { resolveAI } from '@/lib/ai/server';
import { uuid, isChatSource } from '@/lib/chat/shared';
import { activeChatRuns, getThread, prepareChatReply, reconcileChat, runChatReply } from '@/lib/chat/server';
import type { ChatThread, SavedChatMessage } from '@/lib/types';
import { resolveCourseMaterials } from '@/lib/courses/server';
export const runtime = 'nodejs';
export const maxDuration = 1800;
function failure(error: unknown) {
  const message = error instanceof Error ? error.message : 'Chat request failed.';
  return Response.json({ error: message }, { status: /Sign in|session expired/.test(message) ? 401 : 400 });
}
export async function GET(request: NextRequest) {
  try {
    const { db } = await authenticatedClient(request, 'use chat');
    const threadId = request.nextUrl.searchParams.get('threadId');
    if (threadId) {
      if (!uuid(threadId)) throw new Error('Invalid conversation ID.');
      const thread = await getThread(db, threadId);
      await reconcileChat(db, thread.id);
      let query = db.from('chat_messages').select('*').eq('thread_id', thread.id).order('position', { ascending: false }).limit(101);
      const before = request.nextUrl.searchParams.get('before');
      if (before) { if (!/^\d+$/.test(before)) throw new Error('Invalid message position.'); query = query.lt('position', Number(before)); }
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return Response.json({ thread, messages: data.slice(0, 100).reverse(), hasMore: data.length > 100 }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const courseId = request.nextUrl.searchParams.get('courseId');
    const lectureId = request.nextUrl.searchParams.get('lectureId');
    if (!uuid(courseId) || (lectureId && !uuid(lectureId))) throw new Error('Choose a course or lecture.');
    let query = db.from('chat_threads').select('*').eq('course_id', courseId).order('updated_at', { ascending: false }).limit(100);
    query = lectureId ? query.eq('lecture_id', lectureId) : query.is('lecture_id', null);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return Response.json({ threads: data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    const { db, user } = await authenticatedClient(request, 'use chat');
    const body = await request.json();
    if (body?.action === 'stop') {
      if (!uuid(body.messageId)) throw new Error('Invalid reply ID.');
      const { data, error } = await db.from('chat_messages').select('id,thread_id,role,status').eq('id', body.messageId).single();
      if (error || data.role !== 'assistant') throw new Error('Reply not found.');
      activeChatRuns.get(data.id)?.abort();
      if (!activeChatRuns.has(data.id)) {
        const { error: stopError } = await db.from('chat_messages').update({ status: 'stopped' }).eq('id', data.id).in('status', ['pending','streaming']);
        if (stopError) throw new Error(stopError.message);
      }
      return Response.json({ ok: true });
    }
    if (body?.action === 'create_thread') {
      if (!uuid(body.courseId) || (body.lectureId != null && !uuid(body.lectureId))) throw new Error('Choose a valid course or lecture.');
      const { data, error } = await db.from('chat_threads').insert({ owner_id: user.id, course_id: body.courseId, lecture_id: body.lectureId || null }).select().single();
      if (error) throw new Error(error.message);
      return Response.json({ thread: data }, { status: 201 });
    }
    if (body?.action === 'preview') {
      if (!Array.isArray(body.materialIds) || body.materialIds.length > 20 || body.materialIds.some((id: unknown) => !uuid(id)) || typeof body.content !== 'string' || body.content.length > 12000) throw new Error('Select up to 20 sources and enter a shorter message.');
      let thread: ChatThread;
      if (body.threadId) thread = await getThread(db, body.threadId);
      else {
        if (!uuid(body.courseId) || (body.lectureId && !uuid(body.lectureId))) throw new Error('Choose a valid course or lecture.');
        const { data, error } = await db.from('courses').select('id').eq('id', body.courseId).single();
        if (error || !data) throw new Error('Course not found.');
        thread = { id: '', owner_id: user.id, course_id: body.courseId, lecture_id: body.lectureId || null, title: '', source_material_ids: [] };
      }
      const connection = resolveAI(request, user, false);
      const prepared = await prepareChatReply(db, thread, [...new Set<string>(body.materialIds)], body.content, request.signal, connection);
      return Response.json({ usage: prepared.usage, olderMessages: prepared.olderMessages }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (body?.action !== 'send' || !uuid(body.threadId) || !uuid(body.requestId) || typeof body.content !== 'string' || !body.content.trim() || body.content.length > 12000) throw new Error('Send a message with 1 to 12,000 characters.');
    if (!Array.isArray(body.materialIds) || body.materialIds.length > 20 || body.materialIds.some((id: unknown) => !uuid(id))) throw new Error('Select up to 20 source materials.');
    const connection = resolveAI(request, user);
    const ids = [...new Set<string>(body.materialIds)];
    const thread = await getThread(db, body.threadId);
    if (ids.length) {
      const data = await resolveCourseMaterials(db,user.id,thread.course_id,ids,thread.lecture_id);
      if (data.length !== ids.length || data.some((material) => !isChatSource(material))) throw new Error('Sources must belong to this conversation’s course and lecture.');
    }
    await reconcileChat(db, thread.id);
    const { data: previousRequest, error: previousError } = await db.from('chat_messages').select('position').eq('thread_id', thread.id).eq('id', body.requestId).maybeSingle();
    if (previousError) throw new Error(previousError.message);
    const prepared = await prepareChatReply(db, thread, ids, body.content.trim(), request.signal, connection, previousRequest?.position);
    if (!prepared.usage.fits) return Response.json({ error: `Context needs ${prepared.usage.total.toLocaleString()} tokens; this chat uses a ${prepared.usage.limit.toLocaleString()}-token window. Deselect sources or shorten your message.`, usage: prepared.usage }, { status: 413 });
    const { error: sourceError } = await db.from('chat_threads').update({ source_material_ids: ids }).eq('id', thread.id);
    if (sourceError) throw new Error(sourceError.message);
    const { data: turn, error } = await db.rpc('start_chat_turn', { p_thread_id: thread.id, p_request_id: body.requestId, p_content: body.content.trim(), p_model: connection.mode === "local" ? connection.model : `${connection.provider}:${connection.model}` });
    if (error) throw new Error(error.message);
    const assistant = turn.assistant as SavedChatMessage;
    let connected = true; let streamController: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();
    function emit(event: object) { if (connected) { try { streamController.enqueue(encoder.encode(JSON.stringify(event) + '\n')); } catch { connected = false; } } }
    const updatedThread: ChatThread = { ...thread, source_material_ids: ids, title: turn.user.position === 1 ? body.content.trim().replace(/\s+/g, ' ').slice(0, 60) : thread.title };
    let complete: () => void = () => {};
    const finished = new Promise<void>((resolve) => { complete = resolve; });
    if (turn.created) after(() => finished);
    const abort = new AbortController();
    if (turn.created) activeChatRuns.set(assistant.id, abort);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        emit({ type: 'turn', thread: updatedThread, user: turn.user, assistant });
        if (!turn.created) { emit({ type: 'done', message: assistant }); controller.close(); return; }
        void runChatReply(db, updatedThread, assistant, prepared, abort, emit, connection).finally(() => { if (connected) { try { controller.close(); } catch {} } complete(); });
      },
      cancel() { connected = false; }, // Closing the UI detaches; explicit Stop aborts generation.
    });
    return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-AI-Model': connection.model } });
  } catch (error) { return failure(error); }
}
