begin;

-- Joined lessons take their date from the instructor's lesson, and follow later date changes.
create or replace function public.studio_sync_instructor_lessons(p_course_id uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_source record;
  v_lecture uuid;
  v_count integer := 0;
begin
  if v_owner is null then raise exception 'Sign in to load instructor lessons.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('studio-enroll:' || v_owner::text, 0));
  for v_source in
    select sc.course_id, sc.class_id, l.lesson_id, l.name, coalesce(l.lesson_date, current_date) as lesson_date
    from public.studio_course_links sc
    join public.enrollments e on e.class_id=sc.class_id and e.student_id=v_owner
    join public.class_lesson_bank bank on bank.class_id=sc.class_id
    join public.lessons l on l.lesson_id=bank.lesson_id and l.is_published is true
    where sc.owner_id=v_owner and (p_course_id is null or sc.course_id=p_course_id)
    order by sc.course_id, l.lesson_id
  loop
    select lecture_id into v_lecture from public.studio_lesson_links
      where course_id=v_source.course_id and lesson_id=v_source.lesson_id and owner_id=v_owner;
    if v_lecture is null then
      insert into public.lectures(owner_id,course_id,title,lecture_date)
        values(v_owner,v_source.course_id,v_source.name,v_source.lesson_date) returning id into v_lecture;
      insert into public.studio_lesson_links(lecture_id,course_id,owner_id,class_id,lesson_id)
        values(v_lecture,v_source.course_id,v_owner,v_source.class_id,v_source.lesson_id);
    else
      update public.lectures set title=v_source.name, lecture_date=v_source.lesson_date
        where id=v_lecture and owner_id=v_owner
          and (title is distinct from v_source.name or lecture_date is distinct from v_source.lesson_date);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

notify pgrst, 'reload schema';
commit;
