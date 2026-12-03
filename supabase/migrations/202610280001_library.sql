begin;

create type public.term_kind as enum ('quarter', 'semester');
create type public.material_kind as enum ('video', 'audio', 'slides', 'annotated_slides', 'document', 'notes', 'transcript');

create table public.terms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  kind public.term_kind not null,
  starts_on date,
  ends_on date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  unique (id, owner_id),
  unique (owner_id, name)
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  term_id uuid not null,
  code text not null check (length(trim(code)) > 0),
  title text not null check (length(trim(title)) > 0),
  icon text not null default 'book',
  color text not null default 'orange' check (color in ('orange', 'sage', 'lavender', 'blue')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (term_id, owner_id) references public.terms(id, owner_id) on delete cascade,
  unique (id, owner_id)
);

create table public.lectures (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  course_id uuid not null,
  title text not null check (length(trim(title)) > 0),
  lecture_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (course_id, owner_id) references public.courses(id, owner_id) on delete cascade,
  unique (id, course_id, owner_id)
);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  course_id uuid not null,
  lecture_id uuid,
  title text not null check (length(trim(title)) > 0),
  kind public.material_kind not null,
  original_filename text not null,
  storage_key text not null unique,
  size_bytes bigint not null check (size_bytes > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  content text not null default '',
  segments jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (course_id, owner_id) references public.courses(id, owner_id) on delete cascade,
  foreign key (lecture_id, course_id, owner_id) references public.lectures(id, course_id, owner_id) on delete cascade,
  check (split_part(storage_key, '/', 1) = owner_id::text
    and split_part(storage_key, '/', 2) = course_id::text
    and split_part(storage_key, '/', 3) = id::text),
  unique (owner_id, course_id, sha256)
);

create index courses_term_owner_idx on public.courses(term_id, owner_id);
create index lectures_course_date_idx on public.lectures(course_id, lecture_date, created_at);
create index materials_lecture_owner_idx on public.materials(lecture_id, owner_id);
create index materials_course_owner_idx on public.materials(course_id, owner_id);

create function public.set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger terms_updated_at before update on public.terms for each row execute function public.set_updated_at();
create trigger courses_updated_at before update on public.courses for each row execute function public.set_updated_at();
create trigger lectures_updated_at before update on public.lectures for each row execute function public.set_updated_at();
create trigger materials_updated_at before update on public.materials for each row execute function public.set_updated_at();

alter table public.terms enable row level security;
alter table public.courses enable row level security;
alter table public.lectures enable row level security;
alter table public.materials enable row level security;

create policy "Owners manage terms" on public.terms for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "Owners manage courses" on public.courses for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "Owners manage lectures" on public.lectures for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "Owners manage materials" on public.materials for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

grant usage on type public.term_kind, public.material_kind to authenticated;
grant select, insert, update, delete on public.terms, public.courses, public.lectures, public.materials to authenticated;

insert into storage.buckets (id, name, public) values ('course-materials', 'course-materials', false);

create policy "Owners read course files" on storage.objects for select to authenticated
  using (bucket_id = 'course-materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owners upload course files" on storage.objects for insert to authenticated
  with check (bucket_id = 'course-materials'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.courses c where c.id::text = (storage.foldername(name))[2] and c.owner_id = (select auth.uid())));
create policy "Owners remove course files" on storage.objects for delete to authenticated
  using (bucket_id = 'course-materials' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
