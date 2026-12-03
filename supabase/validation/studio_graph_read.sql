-- Validate non-catalog graph access for a student. All changes are rolled back.
begin;
select set_config('studio.graph.professor',(select id::text from auth.users order by created_at limit 1),true);
select set_config('studio.graph.student',(select id::text from auth.users order by created_at offset 1 limit 1),true);
select set_config('studio.graph.outsider',coalesce((select id::text from auth.users order by created_at offset 2 limit 1),''),true);
do $$ begin
  if nullif(current_setting('studio.graph.student'),'') is null then raise exception 'Validation needs two existing Auth accounts.'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('studio.graph.professor'),true);
set local role authenticated;
select public.insert_user_into_respective_table('professor',auth.uid());
with c as (insert into public.classes(name,section_number,level,catalog_course_id) values('__studio_graph_validation__','01',1,null) returning class_id)
select set_config('studio.graph.class',class_id::text,true) from c;
reset role;
insert into public.students(student_id) values(current_setting('studio.graph.student')::uuid) on conflict do nothing;
insert into public.enrollments(student_id,class_id) values(current_setting('studio.graph.student')::uuid,current_setting('studio.graph.class')::bigint);
select set_config('request.jwt.claim.sub',current_setting('studio.graph.student'),true);
set local role authenticated;
do $$ begin
  if not exists(select 1 from public.class_knowledge_graph where class_id=current_setting('studio.graph.class')::bigint) then raise exception 'Enrolled student cannot read graph'; end if;
  begin
    update public.class_knowledge_graph set nodes=array['Unauthorized edit'] where class_id=current_setting('studio.graph.class')::bigint;
    if found then raise exception 'Student can change instructor graph'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;
do $$ begin
  if current_setting('studio.graph.outsider') <> '' then
    perform set_config('request.jwt.claim.sub',current_setting('studio.graph.outsider'),true);
    if exists(select 1 from public.class_knowledge_graph where class_id=current_setting('studio.graph.class')::bigint) then raise exception 'Unenrolled account can read graph'; end if;
  end if;
end $$;
reset role;
select 'PASS: enrolled graph reads, student edit denial, and unenrolled graph isolation' as validation;
rollback;
