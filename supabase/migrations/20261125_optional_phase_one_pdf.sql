-- Allow teams to be created before the phase-one PDF is submitted.
alter table public.teams alter column pdf_path drop not null;
