begin;
-- Students can read the instructor's existing graph after enrollment, including non-catalog classes.
create policy studio_enrolled_graph_read on public.class_knowledge_graph
  for select to authenticated using (
    exists (select 1 from public.enrollments e
      where e.class_id=class_knowledge_graph.class_id and e.student_id=(select auth.uid()))
  );
comment on policy studio_enrolled_graph_read on public.class_knowledge_graph
  is 'Read-only course graph access for enrolled students. No instructor graph edit permissions are added.';
notify pgrst, 'reload schema';
commit;
