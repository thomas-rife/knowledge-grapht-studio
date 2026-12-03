begin;

alter table public.materials
  add column is_ai_generated boolean not null default false,
  add column generated_by text,
  add column generation_metadata jsonb;

alter table public.materials add constraint ai_notes_have_model
  check (not is_ai_generated or (kind = 'notes' and generated_by is not null and length(trim(generated_by)) > 0));
alter table public.materials add constraint materials_id_course_owner_unique unique (id, course_id, owner_id);

create table public.note_generation_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  course_id uuid not null,
  lecture_id uuid not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  progress text not null default 'Queued',
  model text not null,
  source_material_ids uuid[] not null,
  output_material_id uuid,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (lecture_id, course_id, owner_id) references public.lectures(id, course_id, owner_id) on delete cascade,
  foreign key (output_material_id, course_id, owner_id) references public.materials(id, course_id, owner_id)
);
create index note_jobs_course_owner_idx on public.note_generation_jobs(course_id, owner_id, created_at desc);
create unique index one_active_note_job_per_lecture on public.note_generation_jobs(lecture_id) where status in ('queued', 'running');
create trigger note_jobs_updated_at before update on public.note_generation_jobs for each row execute function public.set_updated_at();
alter table public.note_generation_jobs enable row level security;
create policy "Owners manage note jobs" on public.note_generation_jobs for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.note_generation_jobs to authenticated;

commit;
