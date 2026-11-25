-- TeamYar: introduce a higher-privilege superadmin role.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
check (role in ('user','master','superadmin'));

-- Existing master privileges also apply to superadmins.
create or replace function public.is_master()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('master','superadmin')
  );
$$;

-- Return the account list only to superadmins. Auth emails are never exposed directly.
create or replace function public.superadmin_list_users()
returns table(id uuid, email text, full_name text, role text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'superadmin'
  ) then
    raise exception 'فقط سوپرادمین اجازه مشاهده کاربران را دارد.';
  end if;
  return query
  select p.id, u.email::text, p.full_name, p.role
  from public.profiles p
  join auth.users u on u.id = p.id
  order by case p.role when 'superadmin' then 0 when 'master' then 1 else 2 end, p.full_name;
end;
$$;

-- Only superadmins may promote ordinary users or demote masters.
-- Superadmin accounts cannot be changed from this panel.
create or replace function public.superadmin_set_user_role(p_user_id uuid, p_new_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_role text;
  superadmin_count integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and role = 'superadmin'
  ) then
    raise exception 'فقط سوپرادمین اجازه تغییر نقش کاربران را دارد.';
  end if;
  if p_new_role not in ('user','master') then
    raise exception 'نقش انتخاب‌شده نامعتبر است.';
  end if;
  select role into target_role from public.profiles where id = p_user_id for update;
  if not found then raise exception 'کاربر پیدا نشد.'; end if;
  if target_role = 'superadmin' then raise exception 'تغییر نقش سوپرادمین از این بخش مجاز نیست.'; end if;
  update public.profiles set role = p_new_role where id = p_user_id;
end;
$$;

revoke all on function public.superadmin_list_users() from public, anon;
revoke all on function public.superadmin_set_user_role(uuid,text) from public, anon;
grant execute on function public.superadmin_list_users() to authenticated;
grant execute on function public.superadmin_set_user_role(uuid,text) to authenticated;

-- Bootstrap: run this once after replacing the email with your own registered account.
-- update public.profiles p set role='superadmin'
-- from auth.users u where u.id=p.id and lower(u.email)=lower('YOUR_EMAIL@example.com');
