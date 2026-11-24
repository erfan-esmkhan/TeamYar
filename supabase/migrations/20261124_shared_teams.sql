-- TeamYar: allow signed-in users to browse all teams and profile display names.
-- Team PDFs remain private: only the owner and master can read them from Storage.
drop policy if exists "profiles read self or master" on public.profiles;
drop policy if exists "profiles read all authenticated" on public.profiles;
create policy "profiles read all authenticated"
on public.profiles for select to authenticated
using (true);

drop policy if exists "teams read own or master" on public.teams;
drop policy if exists "teams read all authenticated" on public.teams;
create policy "teams read all authenticated"
on public.teams for select to authenticated
using (true);
