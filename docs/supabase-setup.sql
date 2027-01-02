-- StudyFlow optional cloud backup table.
-- Run this in Supabase SQL Editor. Local IndexedDB remains the source of truth.

create table if not exists public.user_backups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.user_backups enable row level security;

revoke all on table public.user_backups from anon;
grant select, insert, update on table public.user_backups to authenticated;

drop policy if exists "Users can read their own StudyFlow backup" on public.user_backups;
create policy "Users can read their own StudyFlow backup"
  on public.user_backups for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own StudyFlow backup" on public.user_backups;
create policy "Users can create their own StudyFlow backup"
  on public.user_backups for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own StudyFlow backup" on public.user_backups;
create policy "Users can update their own StudyFlow backup"
  on public.user_backups for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
