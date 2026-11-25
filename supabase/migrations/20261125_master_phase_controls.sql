-- Persist phase open/closed state for each team.
alter table public.teams
add column if not exists phase_status jsonb not null
default '{"1": true, "2": false, "3": false, "4": false, "5": false}'::jsonb;

-- Only master users can change phase availability.
create or replace function public.set_team_phase_status(
  p_team_id uuid,
  p_phase integer,
  p_open boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_master() then
    raise exception 'فقط مسترها اجازه تغییر وضعیت فازها را دارند.';
  end if;

  if p_phase < 1 or p_phase > 5 then
    raise exception 'شماره فاز نامعتبر است.';
  end if;

  update public.teams
  set phase_status = jsonb_set(
    coalesce(phase_status, '{"1": true, "2": false, "3": false, "4": false, "5": false}'::jsonb),
    array[p_phase::text],
    to_jsonb(p_open),
    true
  )
  where id = p_team_id;

  if not found then
    raise exception 'تیم موردنظر پیدا نشد.';
  end if;
end;
$$;

revoke all on function public.set_team_phase_status(uuid, integer, boolean) from public, anon;
grant execute on function public.set_team_phase_status(uuid, integer, boolean) to authenticated;
