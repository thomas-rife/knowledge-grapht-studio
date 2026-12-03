begin;
set local lock_timeout = '5s';

-- A lecture folder uses the existing lecture and material storage. Its parent
-- must be an instructor lesson in the same student's copy of the course.
alter table public.studio_lesson_links
  add constraint studio_lesson_link_folder_parent_key unique (lecture_id, course_id, owner_id);

alter table public.lectures
  add column parent_lesson_id uuid,
  add constraint studio_lecture_folder_parent_fk
    foreign key (parent_lesson_id, course_id, owner_id)
    references public.studio_lesson_links (lecture_id, course_id, owner_id)
    on delete set null (parent_lesson_id),
  add constraint studio_lecture_folder_not_self check (parent_lesson_id is distinct from id);

create index studio_lecture_folder_parent_idx on public.lectures (parent_lesson_id)
  where parent_lesson_id is not null;

-- An existing instructor lesson cannot itself be turned into a folder.
create policy studio_lecture_folders_are_personal on public.lectures
  as restrictive for update to authenticated
  with check (
    parent_lesson_id is null or not exists (
      select 1 from public.studio_lesson_links link where link.lecture_id = lectures.id
    )
  );

notify pgrst, 'reload schema';
commit;
