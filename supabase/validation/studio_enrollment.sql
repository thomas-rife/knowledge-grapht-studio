-- Run after the enrollment migration, with the project's SQL/admin connection.
-- Uses two existing Auth users; every fixture and profile change is rolled back.
begin;
select set_config('studio.test.professor',(select id::text from auth.users order by created_at limit 1),true);
select set_config('studio.test.student',(select id::text from auth.users order by created_at offset 1 limit 1),true);
do $$ begin
  if nullif(current_setting('studio.test.student'),'') is null then raise exception 'Validation needs two existing Auth accounts.'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('studio.test.professor'),true);
set local role authenticated;
select public.insert_user_into_respective_table('professor',auth.uid());
with c as (insert into public.classes(name,section_number,level) values('__studio_enrollment_validation__','01',1) returning class_id)
select set_config('studio.test.class',class_id::text,true) from c;
with l as (insert into public.lessons(name,topics,is_published) values('__studio_published__',array['Trees'],true) returning lesson_id)
select set_config('studio.test.lesson',lesson_id::text,true) from l;
with l as (insert into public.lessons(name,topics,is_published) values('__studio_draft__',array['Private'],false) returning lesson_id)
select set_config('studio.test.draft',lesson_id::text,true) from l;
insert into public.class_lesson_bank(owner_id,class_id,lesson_id) values
  (auth.uid(),current_setting('studio.test.class')::bigint,current_setting('studio.test.lesson')::bigint),
  (auth.uid(),current_setting('studio.test.class')::bigint,current_setting('studio.test.draft')::bigint);
insert into public.lesson_materials(lesson_id,title,kind,source_type,url,ready) values
  (current_setting('studio.test.lesson')::bigint,'Published resource','notes','link','https://example.com/published',true),
  (current_setting('studio.test.draft')::bigint,'Draft resource','notes','link','https://example.com/draft',true);
do $$ declare v_code text; begin
  loop
    v_code := upper(substr(md5(gen_random_uuid()::text),1,6));
    exit when not exists(select 1 from public.class_codes where class_code=v_code);
  end loop;
  insert into public.class_codes(class_id,class_code,expires_at)
    values(current_setting('studio.test.class')::bigint,v_code,now()+interval '1 day');
  perform set_config('studio.test.code',v_code,true);
end $$;
with t as (insert into public.terms(name,kind) values('__studio_private_term__','semester') returning id)
select set_config('studio.test.foreign_term',id::text,true) from t;
reset role;
-- Existing attempts are changed only inside this rollback transaction.
delete from public.studio_enrollment_attempts where owner_id=current_setting('studio.test.student')::uuid;
select set_config('request.jwt.claim.sub',current_setting('studio.test.student'),true);
set local role authenticated;
do $$ declare v_result jsonb; v_course uuid; v_lecture uuid; v_id uuid := gen_random_uuid(); begin
  v_result := public.studio_join_course(current_setting('studio.test.code'),current_setting('studio.test.foreign_term')::uuid);
  if (v_result->>'status')::integer is distinct from 400 then raise exception 'Foreign term accepted'; end if;
  v_result := public.studio_join_course(lower(current_setting('studio.test.code')));
  if v_result ? 'error' then raise exception 'Valid code rejected: %',v_result->>'error'; end if;
  v_course := (v_result->>'courseId')::uuid;
  perform set_config('studio.test.course',v_course::text,true);
  if not exists(select 1 from public.enrollments where student_id=auth.uid() and class_id=current_setting('studio.test.class')::bigint) then raise exception 'Enrollment missing'; end if;
  if (select count(*) from public.studio_lesson_links where course_id=v_course) <> 1 then raise exception 'Draft lesson imported'; end if;
  select lecture_id into v_lecture from public.studio_lesson_links where course_id=v_course;
  perform set_config('studio.test.lecture',v_lecture::text,true);
  insert into public.materials(id,owner_id,course_id,lecture_id,title,kind,original_filename,storage_key,size_bytes,sha256,content)
    values(v_id,auth.uid(),v_course,v_lecture,'My private note','notes','private.md',auth.uid()::text||'/'||v_course::text||'/'||v_id::text||'/private.md',8,repeat('a',64),'Private');
  v_result := public.studio_join_course(current_setting('studio.test.code'));
  if (v_result->>'courseId')::uuid <> v_course or (v_result->>'alreadyJoined')::boolean is not true then raise exception 'Repeated join is not idempotent'; end if;
  if (select count(*) from public.studio_course_links where class_id=current_setting('studio.test.class')::bigint) <> 1 then raise exception 'Duplicate joined course'; end if;
  if exists(select 1 from public.class_codes where class_id=current_setting('studio.test.class')::bigint) then raise exception 'Student can enumerate join codes'; end if;
  if exists(select 1 from public.lesson_materials where lesson_id=current_setting('studio.test.draft')::bigint) then raise exception 'Draft resource leaked'; end if;
  if (select count(*) from public.lesson_materials where lesson_id=current_setting('studio.test.lesson')::bigint) <> 1 then raise exception 'Published resource missing'; end if;
  begin
    insert into public.enrollments(student_id,class_id) values(auth.uid(),current_setting('studio.test.class')::bigint);
    raise exception 'Direct enrollment bypass accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('studio.test.professor'),true);
do $$ begin
  if exists(select 1 from public.studio_course_links where course_id=current_setting('studio.test.course')::uuid) then raise exception 'Other account can read private Studio links'; end if;
  if exists(select 1 from public.materials where course_id=current_setting('studio.test.course')::uuid) then raise exception 'Instructor can read personal notes'; end if;
end $$;
update public.lessons set name='__studio_updated__' where lesson_id=current_setting('studio.test.lesson')::bigint;
update public.lessons set is_published=true where lesson_id=current_setting('studio.test.draft')::bigint;
select set_config('request.jwt.claim.sub',current_setting('studio.test.student'),true);
select public.studio_sync_instructor_lessons(current_setting('studio.test.course')::uuid);
do $$ begin
  if (select count(*) from public.studio_lesson_links where course_id=current_setting('studio.test.course')::uuid) <> 2 then raise exception 'New publication not synchronized'; end if;
  if not exists(select 1 from public.lectures where id=current_setting('studio.test.lecture')::uuid and title='__studio_updated__') then raise exception 'Lesson rename not synchronized'; end if;
  if not exists(select 1 from public.materials where course_id=current_setting('studio.test.course')::uuid and content='Private') then raise exception 'Personal notes changed by refresh'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('studio.test.professor'),true);
update public.class_codes set expires_at=now()-interval '1 second' where class_id=current_setting('studio.test.class')::bigint;
select set_config('request.jwt.claim.sub',current_setting('studio.test.student'),true);
do $$ declare v_result jsonb; begin
  v_result := public.studio_join_course(current_setting('studio.test.code'));
  if (v_result->>'status')::integer is distinct from 404 then raise exception 'Expired code accepted'; end if;
  for i in 1..11 loop v_result := public.studio_join_course(current_setting('studio.test.code')); end loop;
  if (v_result->>'status')::integer is distinct from 429 then raise exception 'Attempt limit not enforced'; end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform public.studio_join_course(current_setting('studio.test.code'));
    raise exception 'Anonymous enrollment accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select 'PASS: code enrollment, idempotency, term ownership, published-only imports, private notes, refreshed lessons, expired codes, attempt limits, direct-insert denial, and anonymous denial' as validation;
rollback;
