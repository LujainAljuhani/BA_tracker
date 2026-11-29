-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.

-- Who may use the app, and how.
create table if not exists public.members (
  email    text primary key,
  role     text not null check (role in ('owner', 'editor', 'viewer')),
  added_at timestamptz not null default now()
);

-- Projects, requirements and tasks, one row per record.
create table if not exists public.docs (
  collection text not null check (collection in ('projects', 'requirements', 'tasks')),
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);

-- Newer Supabase projects do not expose new tables automatically, so grant access here.
-- Row-level security below still decides which rows each person may read or change.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.docs, public.members to authenticated;

alter table public.members enable row level security;
alter table public.docs    enable row level security;

-- The signed-in person's role, or null when they are not a member.
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.members where email = lower(auth.jwt() ->> 'email')
$$;

-- The first person to sign in becomes the owner. Everyone after that must be added by the owner.
create or replace function public.claim_ownership() returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.jwt() ->> 'email' is null then return ''; end if;
  if exists (select 1 from public.members) then
    return coalesce(public.my_role(), '');
  end if;
  insert into public.members (email, role) values (lower(auth.jwt() ->> 'email'), 'owner');
  return 'owner';
end $$;

revoke all on function public.my_role() from public;
revoke all on function public.claim_ownership() from public;
grant execute on function public.my_role() to authenticated;
grant execute on function public.claim_ownership() to authenticated;

drop policy if exists docs_read   on public.docs;
drop policy if exists docs_insert on public.docs;
drop policy if exists docs_update on public.docs;
drop policy if exists docs_delete on public.docs;
create policy docs_read   on public.docs for select to authenticated using (public.my_role() is not null);
create policy docs_insert on public.docs for insert to authenticated with check (public.my_role() in ('owner', 'editor'));
create policy docs_update on public.docs for update to authenticated using (public.my_role() in ('owner', 'editor')) with check (public.my_role() in ('owner', 'editor'));
create policy docs_delete on public.docs for delete to authenticated using (public.my_role() in ('owner', 'editor'));

drop policy if exists members_read  on public.members;
drop policy if exists members_write on public.members;
create policy members_read  on public.members for select to authenticated using (public.my_role() is not null);
create policy members_write on public.members for all    to authenticated using (public.my_role() = 'owner') with check (public.my_role() = 'owner');

-- Live updates between devices and users.
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;
