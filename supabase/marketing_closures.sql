-- Closed channels for Marketing metrics: a centre's platform channel that was banned or deleted.
-- A closed period starts on closed_on (inclusive). If the centre opens a new channel on the same
-- platform, reopened_on is the first day of the new channel (exclusive end of the closed period).
-- Run once in the Supabase SQL editor after marketing_metrics_schema.sql.

create extension if not exists btree_gist;

create table if not exists public.marketing_closures (
   id uuid primary key default gen_random_uuid(),
   centre_id uuid not null references public.marketing_centres(id) on delete cascade,
   platform_id uuid not null references public.marketing_platforms(id) on delete cascade,
   closed_on date not null check (closed_on between '1900-01-01' and '2199-12-31'),
   reopened_on date check (reopened_on is null or (reopened_on > closed_on and reopened_on <= '2199-12-31')),
   reason text not null check (reason in ('banned', 'deleted', 'other')),
   note text not null default '' check (char_length(note) <= 200),
   updated_by uuid references auth.users(id) on delete set null,
   created_at timestamptz not null default now(),
   -- The same channel can't be closed twice over the same days.
   constraint marketing_closures_no_overlap exclude using gist (
      centre_id with =, platform_id with =, daterange(closed_on, reopened_on, '[)') with &&
   )
);
create index if not exists marketing_closures_pair_idx on public.marketing_closures(centre_id, platform_id, closed_on);

alter table public.marketing_closures enable row level security;
revoke all on public.marketing_closures from anon, authenticated;
grant all on public.marketing_closures to service_role;
