begin;

-- Joined lesson copies are owned by the student, but only personal lessons are deletable.
create policy studio_keep_instructor_lessons on public.lectures
  as restrictive for delete to authenticated
  using (
    not exists (
      select 1 from public.studio_lesson_links as link
      where link.lecture_id = lectures.id and link.owner_id = lectures.owner_id
    )
  );

create function public.studio_delete_personal_lesson(p_lecture_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_course uuid;
begin
  if v_owner is null then
    raise exception 'Sign in to delete a lesson.';
  end if;

  -- Serialize deletion with other changes, including new attachments that reference the lesson.
  select course_id into v_course
  from public.lectures
  where id = p_lecture_id and owner_id = v_owner
  for update;
  if not found then return; end if;

  if exists (select 1 from public.studio_lesson_links where lecture_id = p_lecture_id and owner_id = v_owner) then
    raise exception 'Instructor lessons can’t be deleted.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.note_generation_jobs
    where lecture_id = p_lecture_id and owner_id = v_owner and status in ('queued', 'running')
  ) then
    raise exception 'This lesson is being used to make notes. Try again when they’re ready.';
  end if;

  -- Keep files and notes as course materials rather than cascading their deletion.
  update public.materials set lecture_id = null
  where lecture_id = p_lecture_id and course_id = v_course and owner_id = v_owner;

  delete from public.lectures where id = p_lecture_id and owner_id = v_owner;
  if not found then
    raise exception 'Could not delete this lesson.';
  end if;
end;
$$;

revoke all on function public.studio_delete_personal_lesson(uuid) from public, anon;
grant execute on function public.studio_delete_personal_lesson(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
