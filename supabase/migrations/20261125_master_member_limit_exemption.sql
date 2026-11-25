-- TeamYar: master accounts are exempt from duplicate-person checks.
-- Ordinary users still cannot register an owner/member already listed on another team.
create or replace function public.enforce_team_uniqueness()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_people text[];
  owner_is_master boolean := false;
begin
  perform pg_advisory_xact_lock(74120519);

  select coalesce(p.role = 'master', false)
    into owner_is_master
  from public.profiles p
  where p.id = new.owner_id;

  -- Ordinary accounts can own only one team. Masters are exempt.
  if not owner_is_master and exists (
    select 1
    from public.teams t
    where t.owner_id = new.owner_id
      and t.id <> new.id
  ) then
    raise exception 'ONE_TEAM_PER_ACCOUNT' using errcode = '23505';
  end if;

  -- Team names remain unique for everyone, including masters.
  if exists (
    select 1
    from public.teams t
    where t.id <> new.id
      and lower(regexp_replace(btrim(t.name), '\s+', ' ', 'g')) =
          lower(regexp_replace(btrim(new.name), '\s+', ' ', 'g'))
  ) then
    raise exception 'TEAM_NAME_ALREADY_EXISTS' using errcode = '23505';
  end if;

  -- Only ordinary users are subject to the one-person-one-team rule.
  if not owner_is_master then
    select array_agg(distinct lower(regexp_replace(btrim(person_name), '\s+', ' ', 'g')))
      into new_people
    from (
      select unnest(coalesce(new.members, array[]::text[])) as person_name
      union all
      select p.full_name
      from public.profiles p
      where p.id = new.owner_id
    ) people
    where nullif(btrim(person_name), '') is not null;

    if exists (
      select 1
      from public.teams t
      left join public.profiles p on p.id = t.owner_id
      where t.id <> new.id
        and exists (
          select 1
          from (
            select unnest(coalesce(t.members, array[]::text[])) as person_name
            union all
            select p.full_name
          ) existing_people
          where nullif(btrim(person_name), '') is not null
            and lower(regexp_replace(btrim(person_name), '\s+', ' ', 'g')) =
                any(coalesce(new_people, array[]::text[]))
        )
    ) then
      raise exception 'TEAM_PERSON_ALREADY_REGISTERED' using errcode = '23505';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists teams_enforce_uniqueness on public.teams;
create trigger teams_enforce_uniqueness
before insert or update of owner_id, name, members
on public.teams
for each row
execute function public.enforce_team_uniqueness();
