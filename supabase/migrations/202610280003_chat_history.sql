begin;
create table public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  course_id uuid not null,
  lecture_id uuid,
  title text not null default 'New chat' check (length(trim(title)) > 0),
  source_material_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (course_id, owner_id) references public.courses(id, owner_id) on delete cascade,
  foreign key (lecture_id, course_id, owner_id) references public.lectures(id, course_id, owner_id) on delete cascade,
  unique (id, owner_id)
);
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  thread_id uuid not null,
  position integer not null check (position > 0),
  role text not null check (role in ('user', 'assistant')),
  content text not null default '',
  status text not null default 'complete' check (status in ('pending', 'streaming', 'complete', 'stopped', 'failed')),
  model text,
  reply_to_id uuid,
  context jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (thread_id, owner_id) references public.chat_threads(id, owner_id) on delete cascade,
  unique (thread_id, position),
  unique (id, thread_id, owner_id),
  check ((role = 'user' and status = 'complete' and reply_to_id is null) or (role = 'assistant' and reply_to_id is not null)),
  foreign key (reply_to_id, thread_id, owner_id) references public.chat_messages(id, thread_id, owner_id) on delete cascade
);
create unique index one_active_chat_reply on public.chat_messages(thread_id) where role = 'assistant' and status in ('pending','streaming');
create unique index one_reply_per_chat_message on public.chat_messages(reply_to_id) where role = 'assistant';
create index chat_threads_course_owner_idx on public.chat_threads(owner_id, course_id, lecture_id, updated_at desc);
create trigger chat_threads_updated_at before update on public.chat_threads for each row execute function public.set_updated_at();
create trigger chat_messages_updated_at before update on public.chat_messages for each row execute function public.set_updated_at();
alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
create policy "Owners manage chat threads" on public.chat_threads for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "Owners manage chat messages" on public.chat_messages for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.chat_threads, public.chat_messages to authenticated;

-- Serialize turns within a thread and commit the user/assistant pair atomically.
-- Reusing the same request ID returns the existing pair, preventing duplicate sends.
create function public.start_chat_turn(p_thread_id uuid, p_request_id uuid, p_content text, p_model text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_existing public.chat_messages;
  v_user public.chat_messages;
  v_assistant public.chat_messages;
  v_position integer;
begin
  if v_owner is null then raise exception 'Sign in first'; end if;
  if length(trim(p_content)) = 0 or length(p_content) > 12000 then raise exception 'Message must contain 1 to 12000 characters'; end if;
  perform 1 from public.chat_threads where id = p_thread_id and owner_id = v_owner for update;
  if not found then raise exception 'Conversation not found'; end if;
  select * into v_existing from public.chat_messages where id = p_request_id and thread_id = p_thread_id and owner_id = v_owner;
  if found then
    if v_existing.role <> 'user' or v_existing.content <> p_content then raise exception 'Request ID was already used'; end if;
    select * into v_assistant from public.chat_messages where reply_to_id = v_existing.id;
    return jsonb_build_object('created', false, 'user', to_jsonb(v_existing), 'assistant', to_jsonb(v_assistant));
  end if;
  if exists (select 1 from public.chat_messages where thread_id = p_thread_id and status in ('pending','streaming')) then raise exception 'A reply is already in progress'; end if;
  select coalesce(max(position), 0) + 1 into v_position from public.chat_messages where thread_id = p_thread_id;
  insert into public.chat_messages(id, owner_id, thread_id, position, role, content)
    values (p_request_id, v_owner, p_thread_id, v_position, 'user', p_content) returning * into v_user;
  insert into public.chat_messages(owner_id, thread_id, position, role, status, reply_to_id, model)
    values (v_owner, p_thread_id, v_position + 1, 'assistant', 'pending', p_request_id, p_model) returning * into v_assistant;
  update public.chat_threads set updated_at = now(), title = case when v_position = 1 then left(regexp_replace(trim(p_content), '[[:space:]]+', ' ', 'g'), 60) else title end where id = p_thread_id;
  return jsonb_build_object('created', true, 'user', to_jsonb(v_user), 'assistant', to_jsonb(v_assistant));
end;
$$;
revoke all on function public.start_chat_turn(uuid,uuid,text,text) from public, anon;
grant execute on function public.start_chat_turn(uuid,uuid,text,text) to authenticated;
commit;
