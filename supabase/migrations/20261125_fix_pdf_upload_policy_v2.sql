-- Fix TeamYar PDF upload RLS without relying on SELECT policies on teams/profiles.
-- SECURITY DEFINER lets the policy safely inspect ownership and the master role.
create or replace function public.teamyar_can_upload_pdf(p_team_id uuid, p_phase integer)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'master'
    )
    or exists (
      select 1
      from public.teams t
      where t.id = p_team_id
        and t.owner_id = auth.uid()
        and coalesce((t.phase_status ->> p_phase::text)::boolean, false) = true
    );
$$;

revoke all on function public.teamyar_can_upload_pdf(uuid, integer) from public, anon;
grant execute on function public.teamyar_can_upload_pdf(uuid, integer) to authenticated;

drop policy if exists "teamyar pdf upload owner or master" on storage.objects;
drop policy if exists "team pdf upload owner or master" on storage.objects;
drop policy if exists "team pdf upload own folder" on storage.objects;

create policy "teamyar pdf upload by secure check"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'team-pdfs'
  and (storage.foldername(name))[1] = auth.uid()::text
  and substring(storage.filename(name) from '^phase-([1-5])-') is not null
  and public.teamyar_can_upload_pdf(
    nullif((storage.foldername(name))[2], '')::uuid,
    substring(storage.filename(name) from '^phase-([1-5])-')::integer
  )
);
