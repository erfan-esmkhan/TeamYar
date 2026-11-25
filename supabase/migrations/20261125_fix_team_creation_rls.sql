-- TeamYar: repair team creation and phase PDF RLS for both ordinary users and masters.

-- A signed-in user may create a team only for their own account.
drop policy if exists "teams insert own or master" on public.teams;
create policy "teams insert own or master"
on public.teams
for insert
to authenticated
with check (
  owner_id = (select auth.uid())
  or public.is_master()
);

grant insert on public.teams to authenticated;

-- Uploads must be in the uploader's own top-level folder. The team must already exist.
-- Masters may upload to any team's folder; ordinary users only to their own team,
-- and only while the requested phase is open.
drop policy if exists "team pdf upload owner or master" on storage.objects;
drop policy if exists "team pdf upload own folder" on storage.objects;
create policy "team pdf upload owner or master"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'team-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1
    from public.teams t
    where t.id::text = (storage.foldername(name))[2]
      and (
        public.is_master()
        or (
          t.owner_id = (select auth.uid())
          and substring(storage.filename(name) from '^phase-([1-5])-') is not null
          and coalesce(
            (t.phase_status ->> substring(storage.filename(name) from '^phase-([1-5])-'))::boolean,
            false
          )
        )
      )
  )
);

-- Ensure phase submission metadata can be created/replaced by the owner in open phases,
-- or by a master regardless of phase status.
drop policy if exists "phase files insert owner or master" on public.phase_files;
create policy "phase files insert owner or master"
on public.phase_files
for insert
to authenticated
with check (
  public.is_master()
  or exists (
    select 1
    from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false)
  )
);

drop policy if exists "phase files update owner or master" on public.phase_files;
create policy "phase files update owner or master"
on public.phase_files
for update
to authenticated
using (
  public.is_master()
  or exists (
    select 1
    from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false)
  )
)
with check (
  public.is_master()
  or exists (
    select 1
    from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false)
  )
);

grant select, insert, update, delete on public.phase_files to authenticated;
