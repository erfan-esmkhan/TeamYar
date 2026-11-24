-- Allow master accounts to edit any team's details and replace its PDF.
drop policy if exists "teams update own or master" on public.teams;
create policy "teams update own or master"
on public.teams for update to authenticated
using (owner_id = (select auth.uid()) or public.is_master())
with check (owner_id = (select auth.uid()) or public.is_master());

-- Master uploads replacement PDFs into their own storage folder and can remove old team PDFs.
drop policy if exists "team pdf upload own folder" on storage.objects;
create policy "team pdf upload own folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'team-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "team pdf delete owner or master" on storage.objects;
create policy "team pdf delete owner or master"
on storage.objects for delete to authenticated
using (
  bucket_id = 'team-pdfs'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.is_master()
  )
);
