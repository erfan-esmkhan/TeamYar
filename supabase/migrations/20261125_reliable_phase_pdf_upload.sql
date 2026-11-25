-- TeamYar: make PDF uploads reliable while enforcing ownership and phase locks.
-- Ensure the private bucket exists and accepts PDF files up to 15 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-pdfs', 'team-pdfs', false, 15728640, array['application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = 15728640,
    allowed_mime_types = array['application/pdf'];

-- Upload path must be: <authenticated-user-id>/<team-id>/phase-<1..5>-<timestamp>-<filename>.
-- The first folder is always the uploader, including masters replacing another team's PDF.
drop policy if exists "team pdf upload own folder" on storage.objects;
drop policy if exists "team pdf upload owner or master" on storage.objects;
create policy "team pdf upload authenticated team folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'team-pdfs'
  and (storage.foldername(name))[1] = auth.uid()::text
  and (storage.foldername(name))[2] is not null
  and storage.filename(name) ~ '^phase-[1-5]-'
  and exists (
    select 1 from public.teams t
    where t.id::text = (storage.foldername(name))[2]
      and (t.owner_id = auth.uid() or public.is_master())
      and (
        public.is_master()
        or coalesce((t.phase_status ->> substring(storage.filename(name) from '^phase-([1-5])-'))::boolean, false)
      )
  )
);

-- Register metadata and update legacy phase-one path atomically, without exposing
-- direct table UPDATE permissions to clients.
create or replace function public.register_team_phase_file(
  p_team_id uuid,
  p_phase integer,
  p_file_path text,
  p_file_name text
)
returns public.phase_files
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_uid uuid := auth.uid();
  v_team public.teams;
  v_file public.phase_files;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_phase < 1 or p_phase > 5 then
    raise exception 'INVALID_PHASE' using errcode = '22023';
  end if;

  select * into v_team from public.teams where id = p_team_id;
  if not found then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_team.owner_id <> v_uid and not public.is_master() then
    raise exception 'NOT_TEAM_OWNER_OR_MASTER' using errcode = '42501';
  end if;

  if not public.is_master()
     and not coalesce((v_team.phase_status ->> p_phase::text)::boolean, false) then
    raise exception 'PHASE_CLOSED' using errcode = '42501';
  end if;

  if split_part(p_file_path, '/', 1) <> v_uid::text
     or split_part(p_file_path, '/', 2) <> p_team_id::text
     or split_part(p_file_path, '/', 3) not like 'phase-' || p_phase::text || '-%' then
    raise exception 'INVALID_FILE_PATH' using errcode = '22023';
  end if;

  insert into public.phase_files (team_id, phase, file_path, file_name, uploaded_at)
  values (p_team_id, p_phase, p_file_path, p_file_name, now())
  on conflict (team_id, phase) do update
    set file_path = excluded.file_path,
        file_name = excluded.file_name,
        uploaded_at = excluded.uploaded_at
  returning * into v_file;

  if p_phase = 1 then
    update public.teams set pdf_path = p_file_path where id = p_team_id;
  end if;

  return v_file;
end;
$$;

revoke all on function public.register_team_phase_file(uuid, integer, text, text) from public, anon;
grant execute on function public.register_team_phase_file(uuid, integer, text, text) to authenticated;

grant select on public.phase_files to authenticated;
