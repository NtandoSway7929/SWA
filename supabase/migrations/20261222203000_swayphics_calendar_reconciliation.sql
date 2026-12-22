-- Swayphics Calendar reconciliation previews and approval audit.
-- Scans are read-only. Event mutations are possible only after an active
-- administrator approves a specific preview item with its booking reference.

begin;

create table if not exists public.swayphics_calendar_reconciliation_runs (
    id uuid primary key default gen_random_uuid(),
    initiated_by uuid references auth.users(id) on delete set null,
    status text not null
        check (status in (
            'no_drift',
            'review_required',
            'completed',
            'partial',
            'failed'
        )),
    records_scanned integer not null default 0
        check (records_scanned >= 0),
    findings_count integer not null default 0
        check (findings_count >= 0),
    created_at timestamptz not null default clock_timestamp(),
    completed_at timestamptz
);

create index if not exists swayphics_calendar_reconciliation_runs_created_at_idx
    on public.swayphics_calendar_reconciliation_runs (created_at desc);

create table if not exists public.swayphics_calendar_reconciliation_items (
    id uuid primary key default gen_random_uuid(),
    run_id uuid not null
        references public.swayphics_calendar_reconciliation_runs(id)
        on delete cascade,
    booking_id uuid
        references public.swayphics_bookings(id)
        on delete set null,
    booking_reference text not null
        check (booking_reference ~ '^SW-[A-Z0-9-]{4,24}$'),
    finding_kind text not null
        check (finding_kind in (
            'missing_event',
            'duplicate_events',
            'cancelled_booking_has_event',
            'event_out_of_sync',
            'event_id_conflict',
            'identity_conflict',
            'confirmed_booking_event_cancelled',
            'sync_metadata_stale'
        )),
    suggested_action text not null
        check (suggested_action in (
            'manual_review',
            'create_missing_confirmed_event',
            'update_confirmed_calendar_event',
            'cancel_cancelled_booking_event',
            'repair_booking_sync_metadata'
        )),
    expected_booking_status text not null
        check (expected_booking_status in ('confirmed', 'cancelled')),
    expected_change_version integer not null default 0
        check (expected_change_version >= 0),
    expected_stored_event_id text,
    target_event_id text not null
        check (target_event_id ~ '^[a-v0-9]{66}$'),
    expected_event_updated_at timestamptz,
    expected_event_etag text
        check (expected_event_etag is null or length(expected_event_etag) <= 255),
    action_status text not null
        check (action_status in (
            'approval_required',
            'manual_review',
            'applying',
            'applied',
            'failed',
            'stale'
        )),
    approved_by uuid references auth.users(id) on delete set null,
    approved_at timestamptz,
    applied_at timestamptz,
    result_code text
        check (result_code is null or result_code ~ '^[A-Z0-9_]{1,80}$'),
    created_at timestamptz not null default clock_timestamp(),
    constraint swayphics_calendar_reconciliation_approval_consistency
        check (
            (approved_by is null and approved_at is null)
            or (approved_by is not null and approved_at is not null)
        )
);

create index if not exists swayphics_calendar_reconciliation_items_run_idx
    on public.swayphics_calendar_reconciliation_items (run_id, created_at);

create index if not exists swayphics_calendar_reconciliation_items_booking_idx
    on public.swayphics_calendar_reconciliation_items (booking_id, created_at desc);

alter table public.swayphics_calendar_reconciliation_runs
    enable row level security;
alter table public.swayphics_calendar_reconciliation_items
    enable row level security;

revoke all on table public.swayphics_calendar_reconciliation_runs
    from public, anon;
revoke all on table public.swayphics_calendar_reconciliation_items
    from public, anon;

grant select on table public.swayphics_calendar_reconciliation_runs
    to authenticated;
grant select on table public.swayphics_calendar_reconciliation_items
    to authenticated;
grant all on table public.swayphics_calendar_reconciliation_runs
    to service_role;
grant all on table public.swayphics_calendar_reconciliation_items
    to service_role;

drop policy if exists "Active Swayphics admins can read Calendar reconciliation runs"
    on public.swayphics_calendar_reconciliation_runs;
create policy "Active Swayphics admins can read Calendar reconciliation runs"
    on public.swayphics_calendar_reconciliation_runs
    for select to authenticated
    using (
        exists (
            select 1
            from public.admin_users a
            where a.user_id = (select auth.uid())
              and a.active = true
              and a.role in ('owner', 'team_member')
        )
    );

drop policy if exists "Active Swayphics admins can read Calendar reconciliation items"
    on public.swayphics_calendar_reconciliation_items;
create policy "Active Swayphics admins can read Calendar reconciliation items"
    on public.swayphics_calendar_reconciliation_items
    for select to authenticated
    using (
        exists (
            select 1
            from public.admin_users a
            where a.user_id = (select auth.uid())
              and a.active = true
              and a.role in ('owner', 'team_member')
        )
    );

comment on table public.swayphics_calendar_reconciliation_runs is
    'Audit of bounded, administrator-triggered, read-only Swayphics Calendar reconciliation previews.';
comment on table public.swayphics_calendar_reconciliation_items is
    'Safe per-booking Calendar drift findings and explicit administrator approval/application history. Customer contact details and event descriptions are not stored.';

commit;
