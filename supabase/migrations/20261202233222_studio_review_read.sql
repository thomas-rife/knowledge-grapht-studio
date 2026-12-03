begin;

create policy studio_enrolled_review_read on public.reviews
  for select to authenticated
  using (
    exists (
      select 1 from public.enrollments enrollment
      where enrollment.class_id = reviews.class_id
        and enrollment.student_id = (select auth.uid())
    )
  );

-- Link reads follow review visibility. Link writes still require review ownership.
alter policy instructors_add_review_questions on public.review_questions
  with check (
    exists (
      select 1 from public.reviews review
      where review.id = review_questions.review_id
        and review.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.questions question
      where question.question_id = review_questions.question_id
        and question.owner_id = (select auth.uid())
    )
  );

alter policy instructors_remove_review_questions on public.review_questions
  using (
    exists (
      select 1 from public.reviews review
      where review.id = review_questions.review_id
        and review.owner_id = (select auth.uid())
    )
  );

-- Review-only questions are not in the class question bank, and the underlying
-- table holds answers and generator settings. Expose only the preview fields.
create function public.studio_review_questions(p_review_id uuid)
returns table (question_id bigint, prompt text, question_type text)
language sql stable security definer set search_path = '' as $$
  with enrolled_review as (
    select review.id, review.class_id, review.topic_node_ids
    from public.reviews review
    join public.enrollments enrollment on enrollment.class_id = review.class_id
    where review.id = p_review_id and enrollment.student_id = (select auth.uid())
  ), graph_topics as (
    select btrim(node->>'id') as id, lower(btrim(node->'data'->>'label')) as label
    from enrolled_review review
    join public.class_knowledge_graph graph on graph.class_id = review.class_id
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(graph.react_flow_data[1]->'reactFlowNodes') = 'array'
        then graph.react_flow_data[1]->'reactFlowNodes' else '[]'::jsonb end
    ) as nodes(node)
    where btrim(node->>'id') <> '' and btrim(node->'data'->>'label') <> ''
  ), matching_lessons as (
    select distinct lesson.lesson_id, review.class_id
    from enrolled_review review
    join public.class_lesson_bank link on link.class_id = review.class_id
    join public.lessons lesson on lesson.lesson_id = link.lesson_id
    where lesson.is_published is true
      and (
        link.topic_node_ids && review.topic_node_ids
        or (
          cardinality(link.topic_node_ids) = 0
          and exists (
            select 1 from unnest(lesson.topics) as tags(tag)
            cross join lateral (
              select coalesce(
                (select topic.id from graph_topics topic where topic.id = btrim(tag) limit 1),
                (select min(topic.id) from graph_topics topic
                  where topic.label = lower(btrim(tag)) having count(*) = 1)
              ) as id
            ) resolved
            where resolved.id = any(review.topic_node_ids)
          )
        )
      )
  ), included_questions as (
    select link.question_id
    from enrolled_review review
    join public.review_questions link on link.review_id = review.id
    union
    select link.question_id
    from matching_lessons lesson
    join public.lesson_question_bank link on link.lesson_id = lesson.lesson_id
    join public.questions question on question.question_id = link.question_id
    where question.question_type <> 'generated-practice' or exists (
      select 1 from public.class_question_bank bank
      where bank.class_id = lesson.class_id and bank.question_id = question.question_id
    )
  )
  select question.question_id, question.prompt, question.question_type::text
  from included_questions included
  join public.questions question on question.question_id = included.question_id
  order by question.question_id;
$$;

revoke all on function public.studio_review_questions(uuid) from public, anon;
grant execute on function public.studio_review_questions(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
