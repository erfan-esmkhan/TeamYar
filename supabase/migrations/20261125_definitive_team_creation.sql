-- Definitive team creation path: use a narrow SECURITY DEFINER RPC so stale
-- INSERT policies cannot block a legitimate authenticated owner/master.
alter table public.teams
  alter column phase_status set default '{"1":true,"2":false,"3":false,"4":false,"5":false}'::jsonb;

update public.teams
set phase_status = '{"1":true,"2":false,"3":false,"4":false,"5":false}'::jsonb
where phase_status is null;

create or replace function public.create_team(
  p_team_id uuid,
  p_name text,
  p_members text[],
  p_description text
)
returns public.teams
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_team public.teams;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if nullif(btrim(p_name), '') is null then
    raise exception 'TEAM_NAME_REQUIRED' using errcode = '22023';
  end if;

  insert into public.teams (id, owner_id, name, members, description, pdf_path)
  values (
    coalesce(p_team_id, gen_random_uuid()),
    v_user_id,
    btrim(p_name),
    coalesce(p_members, array[]::text[]),
    coalesce(p_description, ''),
    null
  )
  returning * into v_team;

  return v_team;
end;
$$;

revoke all on function public.create_team(uuid, text, text[], text) from public, anon;
grant execute on function public.create_team(uuid, text, text[], text) to authenticated;

-- Ensure the normal owner/master storage policy is present. Phase 1 is open
-- by default for newly created teams; masters bypass phase status.
drop policy if exists "team pdf upload owner or master" on storage.objects;
create policy "team pdf upload owner or master"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'team-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.teams t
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
