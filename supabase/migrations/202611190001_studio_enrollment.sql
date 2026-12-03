begin;
set local lock_timeout = '5s';

-- These links connect private Studio workspaces to instructor content without copying files.
create table public.studio_course_links (
  course_id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  class_id bigint not null references public.classes(class_id) on delete cascade,
  foreign key (course_id, owner_id) references public.courses(id, owner_id) on delete cascade,
  unique (owner_id, class_id),
  unique (course_id, owner_id, class_id)
);
create table public.studio_lesson_links (
  lecture_id uuid primary key,
  course_id uuid not null,
  owner_id uuid not null,
  class_id bigint not null,
  lesson_id bigint not null references public.lessons(lesson_id) on delete cascade,
  foreign key (lecture_id, course_id, owner_id) references public.lectures(id, course_id, owner_id) on delete cascade,
  foreign key (course_id, owner_id, class_id) references public.studio_course_links(course_id, owner_id, class_id) on delete cascade,
  unique (course_id, lesson_id)
);
create table public.studio_enrollment_attempts (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  attempts integer not null default 0
);
alter table public.studio_course_links enable row level security;
alter table public.studio_lesson_links enable row level security;
alter table public.studio_enrollment_attempts enable row level security;
revoke all on public.studio_course_links, public.studio_lesson_links, public.studio_enrollment_attempts from anon, authenticated;
grant select on public.studio_course_links, public.studio_lesson_links to authenticated;
create policy studio_course_link_owner on public.studio_course_links for select to authenticated using (owner_id = (select auth.uid()));
create policy studio_lesson_link_owner on public.studio_lesson_links for select to authenticated using (owner_id = (select auth.uid()));

create function public.studio_sync_instructor_lessons(p_course_id uuid default null)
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
    select sc.course_id, sc.class_id, l.lesson_id, l.name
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
        values(v_owner,v_source.course_id,v_source.name,current_date) returning id into v_lecture;
      insert into public.studio_lesson_links(lecture_id,course_id,owner_id,class_id,lesson_id)
        values(v_lecture,v_source.course_id,v_owner,v_source.class_id,v_source.lesson_id);
    else
      update public.lectures set title=v_source.name
        where id=v_lecture and owner_id=v_owner and title is distinct from v_source.name;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create function public.studio_join_course(p_code text, p_term_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code,''), '[[:space:]-]', '', 'g'));
  v_class_ids bigint[];
  v_class bigint;
  v_course uuid;
  v_term uuid;
  v_class_name text;
  v_catalog_code text;
  v_attempt public.studio_enrollment_attempts%rowtype;
begin
  if v_owner is null then raise exception 'Sign in to join a course.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('studio-enroll:' || v_owner::text, 0));
  insert into public.studio_enrollment_attempts(owner_id) values(v_owner) on conflict do nothing;
  select * into v_attempt from public.studio_enrollment_attempts where owner_id=v_owner for update;
  if v_attempt.started_at <= now() - interval '15 minutes' then
    update public.studio_enrollment_attempts set started_at=now(),attempts=0 where owner_id=v_owner;
    v_attempt.attempts := 0;
  end if;
  if v_attempt.attempts >= 10 then
    return jsonb_build_object('error','Too many code attempts. Try again in 15 minutes.','status',429);
  end if;
  update public.studio_enrollment_attempts set attempts=attempts+1 where owner_id=v_owner;
  if v_code !~ '^[A-Z0-9]{6}$' then
    return jsonb_build_object('error','Enter the six-character code from your instructor.','status',400);
  end if;
  select array_agg(distinct class_id) into v_class_ids from public.class_codes
    where class_code=v_code and expires_at>now();
  if coalesce(array_length(v_class_ids,1),0) <> 1 then
    return jsonb_build_object('error','This code is invalid or expired. Ask your instructor for a new code.','status',404);
  end if;
  v_class := v_class_ids[1];
  -- Lock the matched code so a concurrent revocation cannot race the enrollment.
  perform 1 from public.class_codes where class_id=v_class and class_code=v_code and expires_at>now() for share;
  if not found then
    return jsonb_build_object('error','This code is invalid or expired. Ask your instructor for a new code.','status',404);
  end if;
  if p_term_id is not null and not exists(select 1 from public.terms where id=p_term_id and owner_id=v_owner) then
    return jsonb_build_object('error','Choose one of your own terms.','status',400);
  end if;
  select c.name, cat.code into v_class_name,v_catalog_code from public.classes c
    left join public.catalog_courses cat on cat.catalog_course_id=c.catalog_course_id where c.class_id=v_class;
  if not found then return jsonb_build_object('error','This course is no longer available.','status',404); end if;
  insert into public.students(student_id,email,display_name)
    select id,email,coalesce(raw_user_meta_data->>'display_name',raw_user_meta_data->>'full_name')
    from auth.users where id=v_owner on conflict(student_id) do nothing;
  insert into public.enrollments(student_id,class_id) values(v_owner,v_class) on conflict(student_id,class_id) do nothing;
  select course_id into v_course from public.studio_course_links where owner_id=v_owner and class_id=v_class;
  if v_course is not null then
    perform public.studio_sync_instructor_lessons(v_course);
    return jsonb_build_object('courseId',v_course,'alreadyJoined',true);
  end if;
  v_term := p_term_id;
  if v_term is null then
    insert into public.terms(owner_id,name,kind) values(v_owner,'Joined courses','semester') on conflict(owner_id,name) do nothing;
    select id into v_term from public.terms where owner_id=v_owner and name='Joined courses';
  end if;
  insert into public.courses(owner_id,term_id,code,title,icon,color)
    values(v_owner,v_term,coalesce(v_catalog_code,left(v_class_name,30)),v_class_name,'book','blue') returning id into v_course;
  insert into public.studio_course_links(course_id,owner_id,class_id) values(v_course,v_owner,v_class);
  perform public.studio_sync_instructor_lessons(v_course);
  return jsonb_build_object('courseId',v_course,'alreadyJoined',false);
end;
$$;

-- Enrollment must go through code validation, not a client-side INSERT bypass.
drop policy if exists "Students can insert new entries upon enrollment" on public.enrollments;
revoke insert on public.enrollments from authenticated;
revoke all on function public.studio_join_course(text,uuid), public.studio_sync_instructor_lessons(uuid) from public,anon;
grant execute on function public.studio_join_course(text,uuid), public.studio_sync_instructor_lessons(uuid) to authenticated;
comment on table public.studio_course_links is 'Private student Studio courses linked to an enrolled instructor class. Created only by code-checked enrollment.';
comment on table public.studio_lesson_links is 'Personal lecture containers for published instructor lessons; student notes remain private and instructor files stay in lesson-materials.';
notify pgrst, 'reload schema';
commit;
