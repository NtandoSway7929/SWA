-- SWAYPHICS BUSINESS FLOW AUTOMATION
-- Run after:
--   1) swayphics-admin-workspace.sql
--   2) swayphics-admin-workspace-security-fix.sql
--   3) swayphics-invoicing.sql
--
-- Creates the operational flow:
-- Enquiry -> Lead -> Follow-up -> Client -> Project -> Portfolio
-- Project -> Review request
-- Invoice -> Payment -> live invoice balance
--
-- Existing records are preserved.

create table if not exists public.workflow_settings (
    id smallint primary key default 1 check (id = 1),
    lead_no_response_days integer not null default 7
        check (lead_no_response_days between 1 and 365),
    review_link text not null
        default 'https://swayphics.co.za/testimonial/',
    updated_at timestamptz not null default now()
);

insert into public.workflow_settings (
    id,
    lead_no_response_days,
    review_link
)
values (
    1,
    7,
    'https://swayphics.co.za/testimonial/'
)
on conflict (id) do nothing;

alter table public.website_enquiries
    add column if not exists contacted_at timestamptz;

alter table public.website_enquiries
    add column if not exists converted_lead_id uuid
    references public.leads(id)
    on delete set null;

create index if not exists enquiries_converted_lead_idx
    on public.website_enquiries(converted_lead_id);

alter table public.leads
    add column if not exists last_contacted_at timestamptz;

alter table public.leads
    drop constraint if exists leads_status_check;

alter table public.leads
    add constraint leads_status_check
    check (
        status in (
            'new',
            'contacted',
            'interested',
            'proposal sent',
            'negotiating',
            'follow-up',
            'not interested',
            'won',
            'lost',
            'dormant'
)
    );

create index if not exists leads_last_contacted_idx
    on public.leads(last_contacted_at);

alter table public.clients
    add column if not exists source_lead_id uuid
    references public.leads(id)
    on delete set null;

create unique index if not exists clients_source_lead_unique_idx
    on public.clients(source_lead_id)
    where source_lead_id is not null;

alter table public.client_projects
    add column if not exists completed_at timestamptz;

alter table public.client_projects
    add column if not exists review_requested_at timestamptz;

alter table public.client_projects
    add column if not exists review_email_status text
        not null default 'not requested';

alter table public.client_projects
    drop constraint if exists client_projects_review_email_status_check;

alter table public.client_projects
    add constraint client_projects_review_email_status_check
    check (
        review_email_status in (
            'not requested',
            'queued',
            'sent',
            'failed'
        )
    );

create table if not exists public.client_review_requests (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null unique
        references public.client_projects(id)
        on delete cascade,
    client_id uuid not null
        references public.clients(id)
        on delete cascade,
    email text,
    review_url text not null,
    status text not null default 'queued'
        check (status in ('queued','sent','failed','skipped')),
    email_id text,
    error_message text,
    requested_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists review_requests_status_idx
    on public.client_review_requests(status);

create index if not exists review_requests_client_idx
    on public.client_review_requests(client_id);

alter table public.portfolio_projects
    add column if not exists source_project_id uuid
    references public.client_projects(id)
    on delete set null;

create unique index if not exists portfolio_source_project_unique_idx
    on public.portfolio_projects(source_project_id)
    where source_project_id is not null;

-- Client records may be deleted from the admin workspace. Related records
-- use their existing foreign-key delete behavior.

-- When a lead enters a contacted/progressed stage, update the last-contacted clock.
create or replace function public.touch_swayphics_lead_contacted()
returns trigger
language plpgsql
as $$
begin
    if (
        new.status in (
            'contacted',
            'interested',
            'proposal sent',
            'negotiating'
        )
        and (
            tg_op = 'INSERT'
            or old.status is distinct from new.status
        )
    ) then
        new.last_contacted_at = now();
    end if;

    return new;
end;
$$;

drop trigger if exists trg_touch_swayphics_lead_contacted
on public.leads;

create trigger trg_touch_swayphics_lead_contacted
before insert or update of status on public.leads
for each row
execute function public.touch_swayphics_lead_contacted();

-- Atomic Enquiry -> Lead conversion used by the Contacted button.
create or replace function public.convert_swayphics_enquiry_to_lead(
    p_enquiry_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_enquiry public.website_enquiries%rowtype;
    v_lead_id uuid;
    v_existing_lead uuid;
    v_days integer;
begin
    if not public.is_swayphics_admin() then
        raise exception 'Active Swayphics admin access required.';
    end if;

    select *
    into v_enquiry
    from public.website_enquiries
    where id = p_enquiry_id
    for update;

    if not found then
        raise exception 'Website enquiry could not be found.';
    end if;

    if v_enquiry.converted_lead_id is not null then
        return v_enquiry.converted_lead_id;
    end if;

    select id
    into v_existing_lead
    from public.leads
    where (
        v_enquiry.email is not null
        and nullif(trim(v_enquiry.business_name), '') is not null
        and lower(trim(email)) = lower(trim(v_enquiry.email))
        and lower(trim(business_name)) =
            lower(trim(v_enquiry.business_name))
    )
    or (
        v_enquiry.email is null
        and nullif(trim(v_enquiry.business_name), '') is not null
        and lower(trim(business_name)) =
            lower(trim(v_enquiry.business_name))
    )
    or (
        nullif(trim(v_enquiry.business_name), '') is null
        and v_enquiry.email is not null
        and lower(trim(email)) = lower(trim(v_enquiry.email))
    )
    order by created_at desc
    limit 1;

    select lead_no_response_days
    into v_days
    from public.workflow_settings
    where id = 1;

    if v_existing_lead is not null then
        v_lead_id := v_existing_lead;

        update public.leads
        set
            business_name =
                coalesce(
                    nullif(trim(v_enquiry.business_name), ''),
                    business_name
                ),
            contact_name =
                coalesce(
                    nullif(trim(v_enquiry.name), ''),
                    contact_name
                ),
            email =
                coalesce(
                    nullif(trim(v_enquiry.email), ''),
                    email
                ),
            phone =
                coalesce(
                    nullif(trim(v_enquiry.phone), ''),
                    phone
                ),
            service_interest =
                coalesce(
                    nullif(trim(v_enquiry.service), ''),
                    service_interest
                ),
            status = case
                when status in ('won', 'lost') then 'contacted'
                else 'contacted'
            end,
            last_contacted_at = now(),
            next_follow_up = current_date + coalesce(v_days, 7),
            updated_at = now()
        where id = v_lead_id;
    else
        insert into public.leads (
            business_name,
            contact_name,
            email,
            phone,
            service_interest,
            source,
            status,
            estimated_value,
            assigned_to,
            next_follow_up,
            last_contacted_at,
            notes
        )
        values (
            coalesce(v_enquiry.business_name, v_enquiry.name, 'Website enquiry'),
            v_enquiry.name,
            v_enquiry.email,
            v_enquiry.phone,
            v_enquiry.service,
            'Website',
            'contacted',
            0,
            auth.uid(),
            current_date + coalesce(v_days, 7),
            now(),
            coalesce(v_enquiry.message, '')
        )
        returning id into v_lead_id;
    end if;

    update public.website_enquiries
    set
        status = 'contacted',
        contacted_at = coalesce(contacted_at, now()),
        converted_lead_id = v_lead_id
    where id = p_enquiry_id;

    return v_lead_id;
end;
$$;

revoke all on function public.convert_swayphics_enquiry_to_lead(uuid) from public;
grant execute on function public.convert_swayphics_enquiry_to_lead(uuid)
to authenticated;

-- Atomic Lead -> Client conversion.
create or replace function public.convert_swayphics_lead_to_client(
    p_lead_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_lead public.leads%rowtype;
    v_client_id uuid;
    v_existing_client uuid;
begin
    if not public.is_swayphics_admin() then
        raise exception 'Active Swayphics admin access required.';
    end if;

    select *
    into v_lead
    from public.leads
    where id = p_lead_id
    for update;

    if not found then
        raise exception 'Lead could not be found.';
    end if;

    if v_lead.converted_client_id is not null then
        return v_lead.converted_client_id;
    end if;

    select id
    into v_existing_client
    from public.clients
    where (
        v_lead.email is not null
        and nullif(trim(v_lead.business_name), '') is not null
        and lower(trim(email)) = lower(trim(v_lead.email))
        and lower(trim(business_name)) =
            lower(trim(v_lead.business_name))
    )
    or (
        v_lead.email is null
        and nullif(trim(v_lead.business_name), '') is not null
        and lower(trim(business_name)) =
            lower(trim(v_lead.business_name))
    )
    or (
        nullif(trim(v_lead.business_name), '') is null
        and v_lead.email is not null
        and lower(trim(email)) = lower(trim(v_lead.email))
    )
    order by created_at desc
    limit 1;

    if v_existing_client is not null then
        v_client_id := v_existing_client;

        update public.clients
        set
            business_name =
                coalesce(
                    nullif(trim(v_lead.business_name), ''),
                    business_name
                ),
            contact_name =
                coalesce(
                    nullif(trim(v_lead.contact_name), ''),
                    contact_name
                ),
            email =
                coalesce(
                    nullif(trim(v_lead.email), ''),
                    email
                ),
            phone =
                coalesce(
                    nullif(trim(v_lead.phone), ''),
                    phone
                ),
            status = 'active',
            source_lead_id = p_lead_id,
            updated_at = now()
        where id = v_client_id;
    else
        insert into public.clients (
            business_name,
            contact_name,
            email,
            phone,
            status,
            assigned_to,
            notes,
            source_lead_id
        )
        values (
            v_lead.business_name,
            v_lead.contact_name,
            v_lead.email,
            v_lead.phone,
            'active',
            coalesce(v_lead.assigned_to, auth.uid()),
            v_lead.notes,
            p_lead_id
        )
        returning id into v_client_id;
    end if;

    update public.leads
    set
        status = 'won',
        converted_client_id = v_client_id,
        next_follow_up = null,
        updated_at = now()
    where id = p_lead_id;

    return v_client_id;
end;
$$;

revoke all on function public.convert_swayphics_lead_to_client(uuid) from public;
grant execute on function public.convert_swayphics_lead_to_client(uuid)
to authenticated;

-- Updated by dashboard_automation_reliability migration: private worker plus authenticated dashboard wrapper.
create schema if not exists innerme_private;

-- The automation has always intended to maintain at most one pending follow-up per lead.
-- Enforce that invariant even if a browser refresh and the scheduler run concurrently.
create unique index if not exists follow_ups_one_pending_per_lead_idx
    on public.follow_ups (lead_id)
    where lead_id is not null and status = 'pending';

create or replace function innerme_private.process_swayphics_stale_leads_internal()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_created integer := 0;
    v_inserted integer := 0;
    v_assigned_to uuid;
    v_days integer;
    v_response_hours integer;
    v_max_attempts integer;
    v_attempt_count integer;
    v_today date := (now() at time zone 'Africa/Johannesburg')::date;
    v_dedupe_key text;
    v_lead public.leads%rowtype;
begin
    select
        coalesce(ws.max_followup_attempts, 5),
        coalesce(ws.new_lead_response_hours, 24)
    into v_max_attempts, v_response_hours
    from public.workflow_settings ws
    where ws.id = 1;

    v_max_attempts := coalesce(v_max_attempts, 5);
    v_response_hours := coalesce(v_response_hours, 24);

    -- New leads receive a pending first-contact task only after the configured
    -- response target has elapsed. Any existing follow-up record, regardless
    -- of status, prevents a second first-contact task from being generated.
    for v_lead in
        select l.*
        from public.leads l
        where l.status = 'new'
          and l.created_at <= now() - make_interval(hours => v_response_hours)
          and not exists (
              select 1
              from public.follow_ups f
              where f.lead_id = l.id
          )
        order by l.created_at asc, l.id
        for update of l skip locked
    loop
        select coalesce(
            (
                select au.user_id
                from public.admin_users au
                where au.user_id = v_lead.assigned_to
                  and au.active = true
                limit 1
            ),
            (
                select au.user_id
                from public.admin_users au
                where au.active = true
                order by case when au.role = 'owner' then 0 else 1 end,
                         au.user_id
                limit 1
            )
        )
        into v_assigned_to;

        -- Never infer WhatsApp registration from a phone number. The task is
        -- an internal reminder only; it does not send an email or message.
        insert into public.follow_ups (
            lead_id, assigned_to, scheduled_for, channel, status, note
        )
        values (
            v_lead.id,
            v_assigned_to,
            v_today,
            case
                when nullif(trim(v_lead.email), '') is not null then 'Email'
                when nullif(trim(v_lead.phone), '') is not null then 'Phone'
                else 'Other'
            end,
            'pending',
            'Automatic first-contact task: response target missed after ' ||
                v_response_hours ||
                ' hours. Verify the contact channel before outreach.'
        )
        on conflict (lead_id)
        where lead_id is not null and status = 'pending'
        do nothing;

        get diagnostics v_inserted = row_count;
        v_created := v_created + v_inserted;
    end loop;

    -- Existing stage-based follow-ups retain their current interval and
    -- attempt-cap behavior. The first-contact task is not counted as a later
    -- follow-up attempt once the lead has been contacted.
    for v_lead in
        select l.*
        from public.leads l
        cross join lateral (
            select
                ws.lead_no_response_days,
                ws.followup_stage_days ->> l.status as stage_days
            from public.workflow_settings ws
            where ws.id = 1
        ) settings
        where l.status in (
            'contacted',
            'interested',
            'proposal sent',
            'negotiating',
            'follow-up'
        )
          and l.last_contacted_at is not null
          and l.last_contacted_at <= now() - make_interval(
              days => case
                  when coalesce(settings.stage_days, '') ~ '^[0-9]{1,3}$'
                    then greatest(1, least(365, settings.stage_days::integer))
                  else coalesce(settings.lead_no_response_days, 7)
              end
          )
          and not exists (
              select 1
              from public.follow_ups f
              where f.lead_id = l.id
                and f.status = 'pending'
          )
        order by l.last_contacted_at asc
        for update of l skip locked
    loop
        select
            case
                when coalesce(ws.followup_stage_days ->> v_lead.status, '') ~ '^[0-9]{1,3}$'
                    then greatest(1, least(365, (ws.followup_stage_days ->> v_lead.status)::integer))
                else coalesce(ws.lead_no_response_days, 7)
            end
        into v_days
        from public.workflow_settings ws
        where ws.id = 1;
        v_days := coalesce(v_days, 7);

        select count(*)
        into v_attempt_count
        from public.follow_ups f
        where f.lead_id = v_lead.id
          and f.status in ('pending', 'completed')
          and coalesce(f.note, '') not like 'Automatic first-contact task:%';

        select coalesce(
            v_lead.assigned_to,
            (
                select au.user_id
                from public.admin_users au
                where au.active = true
                order by case when au.role = 'owner' then 0 else 1 end,
                         au.user_id
                limit 1
            )
        )
        into v_assigned_to;

        if v_attempt_count >= v_max_attempts then
            v_dedupe_key := 'swayphics-followup-limit:' ||
                v_lead.id::text || ':' || v_today::text;

            if v_assigned_to is not null then
                perform public.create_admin_notification(
                    v_assigned_to, null, 'warning', 'lead.followup_limit',
                    'Follow-up limit reached',
                    coalesce(nullif(trim(v_lead.business_name), ''), 'This lead') ||
                        ' has reached the configured limit of ' || v_max_attempts ||
                        ' follow-up attempts. Review the opportunity before further outreach.',
                    'lead', v_lead.id, 'leads', v_dedupe_key
                );
            else
                perform public.notify_admins(
                    null, 'warning', 'lead.followup_limit',
                    'Follow-up limit reached',
                    coalesce(nullif(trim(v_lead.business_name), ''), 'This lead') ||
                        ' has reached the configured limit of ' || v_max_attempts ||
                        ' follow-up attempts. Review the opportunity before further outreach.',
                    'lead', v_lead.id, 'leads', v_dedupe_key, true
                );
            end if;

            update public.leads
            set status = 'follow-up',
                next_follow_up = v_today,
                updated_at = now()
            where id = v_lead.id
              and status in ('contacted', 'interested', 'proposal sent', 'negotiating', 'follow-up');

            continue;
        end if;

        insert into public.follow_ups (
            lead_id, assigned_to, scheduled_for, channel, status, note
        )
        values (
            v_lead.id,
            v_assigned_to,
            v_today,
            case
                when nullif(trim(v_lead.email), '') is not null then 'Email'
                when nullif(trim(v_lead.phone), '') is not null then 'Phone'
                else 'Other'
            end,
            'pending',
            'Automatic follow-up: no response within ' ||
                v_days ||
                ' days for the current lead stage. Verify the contact channel before outreach.'
        )
        on conflict (lead_id)
        where lead_id is not null and status = 'pending'
        do nothing;

        get diagnostics v_inserted = row_count;

        if v_inserted > 0 then
            update public.leads
            set status = 'follow-up',
                next_follow_up = v_today,
                updated_at = now()
            where id = v_lead.id
              and status in (
                  'contacted',
                  'interested',
                  'proposal sent',
                  'negotiating',
                  'follow-up'
              );

            v_created := v_created + v_inserted;
        end if;
    end loop;

    return v_created;
end;
$$;

revoke all privileges
    on function innerme_private.process_swayphics_stale_leads_internal()
    from public, anon, authenticated, service_role;

-- When a lead is moved out of New, close any still-pending automatic
-- first-contact task. Actual contact completes it; terminal dispositions
-- skip it. This keeps the Follow-ups page aligned with the lead's current
-- lifecycle even when the status is changed outside the manual-contact RPC.
create or replace function innerme_private.complete_swayphics_first_contact_followups_on_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if old.status = 'new' and new.status <> 'new' then
        update public.follow_ups f
        set status = case
                when new.status in ('won', 'lost', 'not interested') then 'skipped'
                else 'completed'
            end,
            completed_at = case
                when new.status in ('won', 'lost', 'not interested') then null
                else coalesce(f.completed_at, now())
            end
        where f.lead_id = new.id
          and f.status = 'pending'
          and coalesce(f.note, '') like 'Automatic first-contact task:%';
    end if;

    return new;
end;
$$;

revoke all privileges
    on function innerme_private.complete_swayphics_first_contact_followups_on_status_change()
    from public, anon, authenticated, service_role;

drop trigger if exists trg_complete_swayphics_first_contact_followups on public.leads;
create trigger trg_complete_swayphics_first_contact_followups
after update of status on public.leads
for each row
when (old.status = 'new' and new.status <> 'new')
execute function innerme_private.complete_swayphics_first_contact_followups_on_status_change();

-- Preserve the authenticated dashboard RPC but keep the privileged worker private.
create or replace function public.process_swayphics_stale_leads()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
    if auth.uid() is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics admin access required.';
    end if;

    return innerme_private.process_swayphics_stale_leads_internal();
end;
$$;

revoke all privileges
    on function public.process_swayphics_stale_leads()
    from public, anon, service_role;
grant execute
    on function public.process_swayphics_stale_leads()
    to authenticated;


-- Complete invoice/payment linkage.
alter table public.invoices
    add column if not exists amount_paid numeric(12,2) not null default 0;

alter table public.invoices
    add column if not exists amount_outstanding numeric(12,2) not null default 0;

create or replace function public.recalculate_swayphics_invoice_balance(
    p_invoice_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_total numeric(12,2);
    v_paid numeric(12,2);
    v_outstanding numeric(12,2);
    v_due_date date;
    v_status text;
    v_today date := (now() at time zone 'Africa/Johannesburg')::date;
begin
    select i.total, i.due_date, i.status
    into v_total, v_due_date, v_status
    from public.invoices i
    where i.id = p_invoice_id;

    if not found then
        return;
    end if;

    select coalesce(sum(
        case
            when p.status in ('paid', 'partially paid') then p.amount
            else 0
        end
    ), 0)
    into v_paid
    from public.payments p
    where p.invoice_id = p_invoice_id;

    v_paid := greatest(
        0,
        least(coalesce(v_paid, 0), greatest(coalesce(v_total, 0), 0))
    );
    v_outstanding := greatest(coalesce(v_total, 0) - v_paid, 0);

    update public.invoices i
    set amount_paid = v_paid,
        amount_outstanding = v_outstanding,
        status = case
            when v_status = 'cancelled' then 'cancelled'
            when coalesce(v_total, 0) > 0
                 and v_paid >= coalesce(v_total, 0) then 'paid'
            when v_status = 'draft' and v_paid <= 0 then 'draft'
            when v_due_date is not null
                 and v_due_date < v_today
                 and v_outstanding > 0 then 'overdue'
            when v_paid > 0 then 'partially paid'
            else 'sent'
        end,
        updated_at = now()
    where i.id = p_invoice_id;
end;
$$;

-- Keep draft invoices distinct from invoices that have actually been sent.
alter table public.client_projects
    drop constraint if exists client_projects_payment_status_check;
alter table public.client_projects
    add constraint client_projects_payment_status_check
    check (payment_status in (
        'not invoiced',
        'invoice drafted',
        'invoice sent',
        'partially paid',
        'paid',
        'overdue'
    ));

create or replace function public.sync_swayphics_project_payment_status(
    p_project_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if p_project_id is null then
        return;
    end if;

    update public.client_projects cp
    set payment_status = case
        when exists (
            select 1
            from public.invoices i
            where i.project_id = p_project_id
              and i.status = 'overdue'
              and coalesce(i.amount_outstanding, 0) > 0
        ) then 'overdue'
        when exists (
            select 1
            from public.invoices i
            where i.project_id = p_project_id
              and i.status = 'partially paid'
        ) then 'partially paid'
        when exists (
            select 1
            from public.invoices i
            where i.project_id = p_project_id
              and i.status = 'paid'
        )
        and not exists (
            select 1
            from public.invoices i
            where i.project_id = p_project_id
              and i.status not in ('paid', 'cancelled')
        ) then 'paid'
        when exists (
            select 1
            from public.invoices i
            where i.project_id = p_project_id
              and i.status = 'sent'
        ) then 'invoice sent'
        when exists (
            select 1
            from public.invoices i
            where i.project_id = p_project_id
              and i.status = 'draft'
        ) then 'invoice drafted'
        else 'not invoiced'
    end,
    updated_at = now()
    where cp.id = p_project_id;
end;
$$;

create or replace function public.sync_swayphics_payment_after_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if tg_op = 'DELETE' then
        perform public.recalculate_swayphics_invoice_balance(old.invoice_id);
        if old.project_id is not null then
            perform public.sync_swayphics_project_payment_status(old.project_id);
        end if;
    else
        if new.invoice_id is not null then
            perform public.recalculate_swayphics_invoice_balance(new.invoice_id);
        end if;

        if old.invoice_id is not null
           and old.invoice_id is distinct from new.invoice_id then
            perform public.recalculate_swayphics_invoice_balance(old.invoice_id);
        end if;

        if new.project_id is not null then
            perform public.sync_swayphics_project_payment_status(new.project_id);
        end if;

        if old.project_id is not null
           and old.project_id is distinct from new.project_id then
            perform public.sync_swayphics_project_payment_status(old.project_id);
        end if;
    end if;

    return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sync_swayphics_payment_after_change
on public.payments;

create trigger trg_sync_swayphics_payment_after_change
after insert or update or delete on public.payments
for each row
execute function public.sync_swayphics_payment_after_change();

-- Keep invoice balances correct when invoice totals/due dates change.
create or replace function public.sync_swayphics_invoice_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_paid numeric(12,2);
    v_total numeric(12,2);
    v_outstanding numeric(12,2);
    v_today date := (now() at time zone 'Africa/Johannesburg')::date;
begin
    if tg_op = 'INSERT' then
        new.amount_paid := 0;
        new.amount_outstanding := greatest(coalesce(new.total, 0), 0);
        new.status := case
            when new.status = 'cancelled' then 'cancelled'
            when new.status = 'draft' then 'draft'
            when new.due_date is not null
                 and new.due_date < v_today
                 and coalesce(new.total, 0) > 0 then 'overdue'
            else 'sent'
        end;
        return new;
    end if;

    if new.total is distinct from old.total
       or new.due_date is distinct from old.due_date
       or new.project_id is distinct from old.project_id
       or new.status is distinct from old.status
       or new.amount_paid is distinct from old.amount_paid
       or new.amount_outstanding is distinct from old.amount_outstanding
    then
        select coalesce(sum(
            case
                when p.status in ('paid', 'partially paid') then p.amount
                else 0
            end
        ), 0)
        into v_paid
        from public.payments p
        where p.invoice_id = new.id;

        v_total := greatest(coalesce(new.total, 0), 0);
        v_paid := greatest(0, least(coalesce(v_paid, 0), v_total));
        v_outstanding := greatest(v_total - v_paid, 0);

        new.amount_paid := v_paid;
        new.amount_outstanding := v_outstanding;
        new.status := case
            when new.status = 'cancelled' then 'cancelled'
            when v_total > 0 and v_paid >= v_total then 'paid'
            when new.status = 'draft' and v_paid <= 0 then 'draft'
            when new.due_date is not null
                 and new.due_date < v_today
                 and v_outstanding > 0 then 'overdue'
            when v_paid > 0 then 'partially paid'
            else 'sent'
        end;
    end if;

    return new;
end;
$$;

drop trigger if exists trg_sync_swayphics_invoice_before_change
on public.invoices;

create trigger trg_sync_swayphics_invoice_before_change
before insert or update on public.invoices
for each row
execute function public.sync_swayphics_invoice_after_change();

-- Project completion automation:
--   * create a portfolio record if one does not exist
--   * queue a client review request exactly once
create or replace function public.auto_swayphics_project_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_review_link text;
    v_client_email text;
    v_year integer;
begin
    if new.status = 'completed'
       and (
           tg_op = 'INSERT'
           or old.status is distinct from new.status
       ) then

        v_year :=
            extract(
                year from (
                    now() at time zone 'Africa/Johannesburg'
                )
            )::integer;

        insert into public.portfolio_projects (
            title,
            category,
            description,
            year,
            published,
            source_project_id
        )
        values (
            new.name,
            coalesce(new.service, 'Client work'),
            coalesce(
                new.description,
                'Completed project delivered by Swayphics.'
            ),
            v_year,
            false,
            new.id
        )
        on conflict do nothing;

        if new.client_id is not null then
            select email
            into v_client_email
            from public.clients
            where id = new.client_id;

            select review_link
            into v_review_link
            from public.workflow_settings
            where id = 1;

            insert into public.client_review_requests (
                project_id,
                client_id,
                email,
                review_url,
                status
            )
            values (
                new.id,
                new.client_id,
                v_client_email,
                coalesce(
                    v_review_link,
                    'https://swayphics.co.za/testimonial/'
                ),
                case
                    when coalesce(
                        trim(v_client_email),
                        ''
                    ) = ''
                        then 'skipped'
                    else 'queued'
                end
            )
            on conflict (project_id) do nothing;
        end if;
    end if;

    return new;
end;
$$;

drop trigger if exists trg_auto_swayphics_project_completion
on public.client_projects;

create trigger trg_auto_swayphics_project_completion
after insert or update of status on public.client_projects
for each row
execute function public.auto_swayphics_project_completion();

-- Set completed_at automatically in the South African timezone context.
create or replace function public.set_swayphics_project_completed_at()
returns trigger
language plpgsql
as $$
begin
    if new.status = 'completed'
       and (
           tg_op = 'INSERT'
           or old.status is distinct from new.status
       ) then
        new.completed_at = coalesce(
            new.completed_at,
            now()
        );
    end if;

    return new;
end;
$$;

drop trigger if exists trg_set_swayphics_project_completed_at
on public.client_projects;

create trigger trg_set_swayphics_project_completed_at
before insert or update of status on public.client_projects
for each row
execute function public.set_swayphics_project_completed_at();

-- Permissions and RLS for the new workflow tables.
alter table public.workflow_settings enable row level security;
alter table public.client_review_requests enable row level security;

grant select on table public.workflow_settings to authenticated;
grant select, insert, update, delete
on table public.client_review_requests
to authenticated;

grant all privileges on table public.workflow_settings
to service_role;

grant all privileges on table public.client_review_requests
to service_role;

drop policy if exists "Swayphics admins can view workflow settings"
on public.workflow_settings;

create policy "Swayphics admins can view workflow settings"
on public.workflow_settings
for select
to authenticated
using (public.is_swayphics_admin());

drop policy if exists "Swayphics admins can view review requests"
on public.client_review_requests;

create policy "Swayphics admins can view review requests"
on public.client_review_requests
for select
to authenticated
using (public.is_swayphics_admin());

drop policy if exists "Swayphics admins can manage review requests"
on public.client_review_requests;

create policy "Swayphics admins can manage review requests"
on public.client_review_requests
for all
to authenticated
using (public.is_swayphics_admin())
with check (public.is_swayphics_admin());

grant all privileges on table public.clients to service_role;
grant all privileges on table public.client_projects to service_role;
grant all privileges on table public.payments to service_role;
grant all privileges on table public.invoices to service_role;
grant all privileges on table public.invoice_items to service_role;
grant all privileges on table public.portfolio_projects to service_role;

-- Keep the next contact date populated when a completed follow-up updates the contact clock.
create or replace function public.ensure_swayphics_next_followup_date()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_days integer;
begin
    if new.last_contacted_at is not null
       and new.next_follow_up is null
       and new.status in (
           'contacted',
           'interested',
           'proposal sent',
           'negotiating',
           'follow-up'
       )
       and (
           tg_op = 'INSERT'
           or new.last_contacted_at is distinct from old.last_contacted_at
       )
    then
        select coalesce(
            (select ws.lead_no_response_days
             from public.workflow_settings ws
             where ws.id = 1),
            7
        )
        into v_days;

        new.next_follow_up :=
            (new.last_contacted_at at time zone 'Africa/Johannesburg')::date
            + v_days;
    end if;

    return new;
end;
$$;

revoke all privileges
    on function public.ensure_swayphics_next_followup_date()
    from public, anon, authenticated, service_role;

drop trigger if exists trg_z_ensure_swayphics_next_followup_date
    on public.leads;
create trigger trg_z_ensure_swayphics_next_followup_date
    before insert or update on public.leads
    for each row
    execute function public.ensure_swayphics_next_followup_date();

-- Ensure the stale-lead processor runs every 15 minutes, even when the dashboard is closed.
create extension if not exists pg_cron;
do $$
declare
    v_job_id bigint;
begin
    for v_job_id in
        select jobid
        from cron.job
        where jobname = 'swayphics-stale-lead-followups'
    loop
        perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
        'swayphics-stale-lead-followups',
        '*/15 * * * *',
        'select innerme_private.process_swayphics_stale_leads_internal();'
    );
end;
$$;

notify pgrst, 'reload schema';

-- Synchronize project payment status after invoice insert/update/delete.
create or replace function public.sync_swayphics_project_after_invoice_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if tg_op = 'DELETE' then
        perform public.sync_swayphics_project_payment_status(old.project_id);
        return old;
    end if;

    perform public.sync_swayphics_project_payment_status(new.project_id);

    if tg_op = 'UPDATE'
       and old.project_id is distinct from new.project_id then
        perform public.sync_swayphics_project_payment_status(old.project_id);
    end if;

    return new;
end;
$$;

revoke all privileges
    on function public.recalculate_swayphics_invoice_balance(uuid)
    from public, anon, authenticated, service_role;
revoke all privileges
    on function public.sync_swayphics_project_payment_status(uuid)
    from public, anon, authenticated, service_role;
revoke all privileges
    on function public.sync_swayphics_invoice_after_change()
    from public, anon, authenticated, service_role;
revoke all privileges
    on function public.sync_swayphics_project_after_invoice_change()
    from public, anon, authenticated, service_role;

drop trigger if exists trg_sync_swayphics_project_after_invoice_change
    on public.invoices;
create trigger trg_sync_swayphics_project_after_invoice_change
    after insert or update or delete on public.invoices
    for each row
    execute function public.sync_swayphics_project_after_invoice_change();

-- Date-boundary sweep: statuses and project payment indicators remain current after due dates pass.
create or replace function innerme_private.refresh_swayphics_invoice_statuses_internal()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_today date := (now() at time zone 'Africa/Johannesburg')::date;
    v_updated integer := 0;
begin
    update public.invoices i
    set status = 'overdue',
        updated_at = now()
    where i.archived = false
      and i.status in ('sent', 'partially paid')
      and i.due_date is not null
      and i.due_date < v_today
      and coalesce(i.amount_outstanding, 0) > 0;

    get diagnostics v_updated = row_count;
    return v_updated;
end;
$$;

revoke all privileges
    on function innerme_private.refresh_swayphics_invoice_statuses_internal()
    from public, anon, authenticated, service_role;

create extension if not exists pg_cron;
do $$
declare
    v_job_id bigint;
begin
    for v_job_id in
        select jobid
        from cron.job
        where jobname = 'swayphics-invoice-status-refresh'
    loop
        perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
        'swayphics-invoice-status-refresh',
        '5 0 * * *',
        'select innerme_private.refresh_swayphics_invoice_statuses_internal();'
    );
end;
$$;

notify pgrst, 'reload schema';

-- Repair active contact records created before next-follow-up dates were auto-populated.
do $$
declare
    v_days integer;
begin
    select coalesce(
        (select ws.lead_no_response_days
         from public.workflow_settings ws
         where ws.id = 1),
        7
    )
    into v_days;

    update public.leads l
    set next_follow_up =
        (l.last_contacted_at at time zone 'Africa/Johannesburg')::date + v_days
    where l.next_follow_up is null
      and l.last_contacted_at is not null
      and l.status in (
          'contacted',
          'interested',
          'proposal sent',
          'negotiating',
          'follow-up'
      );
end;
$$;

-- Notify admins about first contact/follow-ups due today or already overdue.
create or replace function innerme_private.generate_swayphics_due_lead_notifications_internal()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_today date := (now() at time zone 'Africa/Johannesburg')::date;
    v_count integer := 0;
    r record;
    v_event_type text;
    v_title text;
    v_message text;
    v_dedupe_key text;
begin
    for r in
        select l.id, l.business_name, l.contact_name, l.status,
               l.assigned_to, l.next_follow_up
        from public.leads l
        where l.status not in ('won', 'lost', 'not interested')
          and l.next_follow_up <= v_today
        order by l.next_follow_up, l.business_name, l.id
    loop
        if r.next_follow_up < v_today then
            v_event_type := 'lead.overdue';
            if r.status = 'new' then
                v_title := 'First contact overdue';
                v_message := coalesce(
                    nullif(trim(r.business_name), ''),
                    nullif(trim(r.contact_name), ''),
                    'Lead'
                ) || ' was due for first contact on ' ||
                    to_char(r.next_follow_up, 'DD Mon YYYY') || '.';
            else
                v_title := 'Lead follow-up overdue';
                v_message := coalesce(
                    nullif(trim(r.business_name), ''),
                    nullif(trim(r.contact_name), ''),
                    'Lead'
                ) || ' had a follow-up due on ' ||
                    to_char(r.next_follow_up, 'DD Mon YYYY') || '.';
            end if;
        else
            v_event_type := 'lead.due_today';
            if r.status = 'new' then
                v_title := 'First contact due today';
                v_message := coalesce(
                    nullif(trim(r.business_name), ''),
                    nullif(trim(r.contact_name), ''),
                    'Lead'
                ) || ' is scheduled for first contact today.';
            else
                v_title := 'Lead follow-up due today';
                v_message := coalesce(
                    nullif(trim(r.business_name), ''),
                    nullif(trim(r.contact_name), ''),
                    'Lead'
                ) || ' has a follow-up scheduled for today.';
            end if;
        end if;

        v_dedupe_key := 'swayphics-lead-schedule:' ||
            r.id::text || ':' || v_today::text;

        if r.assigned_to is not null then
            perform public.create_admin_notification(
                r.assigned_to, null,
                'warning',
                v_event_type,
                v_title,
                v_message,
                'lead',
                r.id,
                'leads',
                v_dedupe_key
            );
        else
            perform public.notify_admins(
                null,
                'warning',
                v_event_type,
                v_title,
                v_message,
                'lead',
                r.id,
                'leads',
                v_dedupe_key,
                true
            );
        end if;

        v_count := v_count + 1;
    end loop;

    return v_count;
end;
$$;


revoke all privileges
    on function innerme_private.generate_swayphics_due_lead_notifications_internal()
    from public, anon, authenticated, service_role;

do $$
declare
    v_job_id bigint;
begin
    for v_job_id in
        select jobid
        from cron.job
        where jobname = 'swayphics-leads-due-today'
    loop
        perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
        'swayphics-leads-due-today',
        '*/15 * * * *',
        'select innerme_private.generate_swayphics_due_lead_notifications_internal();'
    );
end;
$$;

notify pgrst, 'reload schema';

-- Notify administrators when sent quotes reach their validity date.
create or replace function innerme_private.generate_swayphics_quote_expiry_notifications_internal()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_today date := (now() at time zone 'Africa/Johannesburg')::date;
    v_count integer := 0;
    r record;
    v_title text;
    v_message text;
    v_severity text;
    v_event_type text;
    v_dedupe_key text;
begin
    for r in
        select
            q.id,
            q.quote_number,
            q.title,
            q.valid_until,
            coalesce(l.assigned_to, c.assigned_to) as assigned_to
        from public.quotes q
        left join public.leads l on l.id = q.lead_id
        left join public.clients c on c.id = q.client_id
        where q.status = 'sent'
          and q.valid_until is not null
          and q.valid_until <= v_today
        order by q.valid_until asc, q.id
    loop
        if r.valid_until = v_today then
            v_title := 'Quote expires today';
            v_severity := 'warning';
            v_event_type := 'quote.expiry_due';
            v_message := coalesce(
                nullif(trim(r.quote_number), ''),
                nullif(trim(r.title), ''),
                'Quote'
            ) || ' is due to expire today. Review the prospect and decide whether to follow up.';
        else
            v_title := 'Quote has expired';
            v_severity := 'danger';
            v_event_type := 'quote.expired';
            v_message := coalesce(
                nullif(trim(r.quote_number), ''),
                nullif(trim(r.title), ''),
                'Quote'
            ) || ' expired on ' || to_char(r.valid_until, 'DD Mon YYYY') ||
            '. Verify its current status before re-engaging the prospect.';
        end if;

        v_dedupe_key := 'swayphics-quote-validity:' ||
            r.id::text || ':' || r.valid_until::text || ':' ||
            case when r.valid_until = v_today then 'due' else 'expired' end;

        if r.assigned_to is not null then
            perform public.create_admin_notification(
                r.assigned_to, null,
                v_severity,
                v_event_type,
                v_title,
                v_message,
                'quote',
                r.id,
                'quotes',
                v_dedupe_key
            );
        else
            perform public.notify_admins(
                null,
                v_severity,
                v_event_type,
                v_title,
                v_message,
                'quote',
                r.id,
                'quotes',
                v_dedupe_key,
                true
            );
        end if;

        v_count := v_count + 1;
    end loop;

    return v_count;
end;
$$;

revoke all privileges
    on function innerme_private.generate_swayphics_quote_expiry_notifications_internal()
    from public, anon, authenticated, service_role;

do $$
declare
    v_job_id bigint;
begin
    for v_job_id in
        select jobid
        from cron.job
        where jobname = 'swayphics-quote-expiry-reminders'
    loop
        perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
        'swayphics-quote-expiry-reminders',
        '*/15 * * * *',
        'select innerme_private.generate_swayphics_quote_expiry_notifications_internal();'
    );
end;
$$;

notify pgrst, 'reload schema';

-- Business controls and governance: baseline equivalent of admin_dashboard_business_controls.
alter table public.workflow_settings
    add column if not exists new_lead_response_hours integer not null default 24
        check (new_lead_response_hours between 1 and 720),
    add column if not exists followup_stage_days jsonb not null default '{}'::jsonb
        check (jsonb_typeof(followup_stage_days) = 'object'),
    add column if not exists max_followup_attempts integer not null default 5
        check (max_followup_attempts between 1 and 20),
    add column if not exists monthly_revenue_target numeric(12,2) not null default 0
        check (monthly_revenue_target >= 0),
    add column if not exists monthly_new_leads_target integer not null default 0
        check (monthly_new_leads_target >= 0),
    add column if not exists monthly_proposals_target integer not null default 0
        check (monthly_proposals_target >= 0),
    add column if not exists monthly_wins_target integer not null default 0
        check (monthly_wins_target >= 0),
    add column if not exists target_conversion_rate numeric(5,2) not null default 0
        check (target_conversion_rate between 0 and 100),
    add column if not exists quote_validity_days integer not null default 14
        check (quote_validity_days between 1 and 365),
    add column if not exists invoice_payment_terms_days integer not null default 7
        check (invoice_payment_terms_days between 0 and 365),
    add column if not exists default_project_duration_days integer not null default 14
        check (default_project_duration_days between 1 and 365),
    add column if not exists default_project_task_template jsonb not null default '[]'::jsonb
        check (jsonb_typeof(default_project_task_template) = 'array');

-- Use stage-specific intervals when configured; otherwise fall back to the legacy
-- lead_no_response_days value so existing installations retain their behaviour.
create or replace function public.ensure_swayphics_next_followup_date()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_days integer;
    v_raw_days text;
begin
    if new.last_contacted_at is not null
       and new.status in (
           'contacted',
           'interested',
           'proposal sent',
           'negotiating',
           'follow-up'
       )
       and (
           (
               new.next_follow_up is null
               and (
                   tg_op = 'INSERT'
                   or new.last_contacted_at is distinct from old.last_contacted_at
               )
           )
           or (
               tg_op = 'UPDATE'
               and new.next_follow_up is not distinct from old.next_follow_up
               and (
                   new.last_contacted_at is distinct from old.last_contacted_at
                   or new.status is distinct from old.status
               )
           )
       )
    then
        select ws.followup_stage_days ->> new.status,
               ws.lead_no_response_days
        into v_raw_days, v_days
        from public.workflow_settings ws
        where ws.id = 1;

        if coalesce(v_raw_days, '') ~ '^[0-9]{1,3}$' then
            v_days := greatest(1, least(365, v_raw_days::integer));
        end if;

        v_days := coalesce(v_days, 7);
        new.next_follow_up :=
            (new.last_contacted_at at time zone 'Africa/Johannesburg')::date
            + v_days;
    end if;

    return new;
end;
$$;

drop trigger if exists trg_z_ensure_swayphics_next_followup_date on public.leads;
create trigger trg_z_ensure_swayphics_next_followup_date
before insert or update on public.leads
for each row execute function public.ensure_swayphics_next_followup_date();

-- Stage-aware background follow-up worker. The configured cap sends a daily
-- review alert instead of generating unlimited follow-up tasks.
create or replace function innerme_private.process_swayphics_stale_leads_internal()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_created integer := 0;
    v_inserted integer := 0;
    v_assigned_to uuid;
    v_days integer;
    v_max_attempts integer;
    v_attempt_count integer;
    v_today date := (now() at time zone 'Africa/Johannesburg')::date;
    v_dedupe_key text;
    v_lead public.leads%rowtype;
begin
    select coalesce(ws.max_followup_attempts, 5)
    into v_max_attempts
    from public.workflow_settings ws
    where ws.id = 1;
    v_max_attempts := coalesce(v_max_attempts, 5);

    for v_lead in
        select l.*
        from public.leads l
        cross join lateral (
            select
                ws.lead_no_response_days,
                ws.followup_stage_days ->> l.status as stage_days
            from public.workflow_settings ws
            where ws.id = 1
        ) settings
        where l.status in (
            'contacted',
            'interested',
            'proposal sent',
            'negotiating',
            'follow-up'
        )
          and l.last_contacted_at is not null
          and l.last_contacted_at <= now() - make_interval(
              days => case
                  when coalesce(settings.stage_days, '') ~ '^[0-9]{1,3}$'
                    then greatest(1, least(365, settings.stage_days::integer))
                  else coalesce(settings.lead_no_response_days, 7)
              end
          )
          and not exists (
              select 1
              from public.follow_ups f
              where f.lead_id = l.id
                and f.status = 'pending'
          )
        order by l.last_contacted_at asc
        for update of l skip locked
    loop
        select
            case
                when coalesce(ws.followup_stage_days ->> v_lead.status, '') ~ '^[0-9]{1,3}$'
                    then greatest(1, least(365, (ws.followup_stage_days ->> v_lead.status)::integer))
                else coalesce(ws.lead_no_response_days, 7)
            end
        into v_days
        from public.workflow_settings ws
        where ws.id = 1;
        v_days := coalesce(v_days, 7);

        select count(*)
        into v_attempt_count
        from public.follow_ups f
        where f.lead_id = v_lead.id
          and f.status in ('pending', 'completed');

        select coalesce(
            v_lead.assigned_to,
            (
                select au.user_id
                from public.admin_users au
                where au.active = true
                order by case when au.role = 'owner' then 0 else 1 end,
                         au.user_id
                limit 1
            )
        )
        into v_assigned_to;

        if v_attempt_count >= v_max_attempts then
            v_dedupe_key := 'swayphics-followup-limit:' ||
                v_lead.id::text || ':' || v_today::text;

            if v_assigned_to is not null then
                perform public.create_admin_notification(
                    v_assigned_to, null, 'warning', 'lead.followup_limit',
                    'Follow-up limit reached',
                    coalesce(nullif(trim(v_lead.business_name), ''), 'This lead') ||
                        ' has reached the configured limit of ' || v_max_attempts ||
                        ' follow-up attempts. Review the opportunity before further outreach.',
                    'lead', v_lead.id, 'leads', v_dedupe_key
                );
            else
                perform public.notify_admins(
                    null, 'warning', 'lead.followup_limit',
                    'Follow-up limit reached',
                    coalesce(nullif(trim(v_lead.business_name), ''), 'This lead') ||
                        ' has reached the configured limit of ' || v_max_attempts ||
                        ' follow-up attempts. Review the opportunity before further outreach.',
                    'lead', v_lead.id, 'leads', v_dedupe_key, true
                );
            end if;

            update public.leads
            set status = 'follow-up',
                next_follow_up = v_today,
                updated_at = now()
            where id = v_lead.id
              and status in ('contacted', 'interested', 'proposal sent', 'negotiating', 'follow-up');

            continue;
        end if;

        insert into public.follow_ups (
            lead_id, assigned_to, scheduled_for, channel, status, note
        )
        values (
            v_lead.id,
            v_assigned_to,
            v_today,
            case
                when nullif(trim(v_lead.email), '') is not null then 'Email'
                when nullif(trim(v_lead.phone), '') is not null then 'Phone'
                else 'Other'
            end,
            'pending',
            'Automatic follow-up: no response within ' ||
                v_days ||
                ' days for the current lead stage. Verify the contact channel before outreach.'
        )
        on conflict (lead_id)
        where lead_id is not null and status = 'pending'
        do nothing;

        get diagnostics v_inserted = row_count;

        if v_inserted > 0 then
            update public.leads
            set status = 'follow-up',
                next_follow_up = v_today,
                updated_at = now()
            where id = v_lead.id
              and status in (
                  'contacted',
                  'interested',
                  'proposal sent',
                  'negotiating',
                  'follow-up'
              );

            v_created := v_created + 1;
        end if;
    end loop;

    return v_created;
end;
$$;

revoke all privileges
    on function innerme_private.process_swayphics_stale_leads_internal()
    from public, anon, authenticated, service_role;

-- Respect the configured first-response SLA, in addition to due/overdue dates.
create or replace function innerme_private.generate_swayphics_due_lead_notifications_internal()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_today date := (now() at time zone 'Africa/Johannesburg')::date;
    v_response_hours integer;
    v_count integer := 0;
    r record;
    v_event_type text;
    v_title text;
    v_message text;
    v_dedupe_key text;
begin
    select coalesce(ws.new_lead_response_hours, 24)
    into v_response_hours
    from public.workflow_settings ws
    where ws.id = 1;
    v_response_hours := coalesce(v_response_hours, 24);

    for r in
        select l.id, l.business_name, l.contact_name, l.status,
               l.assigned_to, l.next_follow_up, l.created_at
        from public.leads l
        where l.status not in ('won', 'lost', 'not interested')
          and (
              l.next_follow_up <= v_today
              or (
                  l.status = 'new'
                  and l.created_at <= now() - make_interval(hours => v_response_hours)
              )
          )
        order by l.next_follow_up nulls first, l.business_name, l.id
    loop
        if r.status = 'new'
           and r.created_at <= now() - make_interval(hours => v_response_hours) then
            v_event_type := 'lead.response_overdue';
            v_title := 'New lead response target missed';
            v_message := coalesce(
                nullif(trim(r.business_name), ''),
                nullif(trim(r.contact_name), ''),
                'Lead'
            ) || ' has been awaiting a first response for longer than the configured ' ||
                v_response_hours || '-hour target.';
        elsif r.next_follow_up < v_today then
            v_event_type := 'lead.overdue';
            if r.status = 'new' then
                v_title := 'First contact overdue';
                v_message := coalesce(nullif(trim(r.business_name), ''), nullif(trim(r.contact_name), ''), 'Lead') ||
                    ' was due for first contact on ' || to_char(r.next_follow_up, 'DD Mon YYYY') || '.';
            else
                v_title := 'Lead follow-up overdue';
                v_message := coalesce(nullif(trim(r.business_name), ''), nullif(trim(r.contact_name), ''), 'Lead') ||
                    ' had a follow-up due on ' || to_char(r.next_follow_up, 'DD Mon YYYY') || '.';
            end if;
        else
            v_event_type := 'lead.due_today';
            if r.status = 'new' then
                v_title := 'First contact due today';
                v_message := coalesce(nullif(trim(r.business_name), ''), nullif(trim(r.contact_name), ''), 'Lead') ||
                    ' is scheduled for first contact today.';
            else
                v_title := 'Lead follow-up due today';
                v_message := coalesce(nullif(trim(r.business_name), ''), nullif(trim(r.contact_name), ''), 'Lead') ||
                    ' has a follow-up scheduled for today.';
            end if;
        end if;

        v_dedupe_key := 'swayphics-lead-schedule:' ||
            r.id::text || ':' || v_today::text;

        if r.assigned_to is not null then
            perform public.create_admin_notification(
                r.assigned_to, null, 'warning', v_event_type, v_title, v_message,
                'lead', r.id, 'leads', v_dedupe_key
            );
        else
            perform public.notify_admins(
                null, 'warning', v_event_type, v_title, v_message,
                'lead', r.id, 'leads', v_dedupe_key, true
            );
        end if;

        v_count := v_count + 1;
    end loop;

    return v_count;
end;
$$;

revoke all privileges
    on function innerme_private.generate_swayphics_due_lead_notifications_internal()
    from public, anon, authenticated, service_role;

-- Default commercial terms apply only to new records and never rewrite existing
-- issued documents or already-entered due dates. Separate functions keep record
-- fields table-specific so quote triggers never resolve invoice-only columns.
create or replace function public.apply_swayphics_invoice_payment_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_days integer;
begin
    if new.due_date is null then
        select coalesce(ws.invoice_payment_terms_days, 7)
        into v_days
        from public.workflow_settings ws
        where ws.id = 1;

        new.due_date := coalesce(new.issue_date, current_date) + coalesce(v_days, 7);
    end if;
    return new;
end;
$$;

create or replace function public.apply_swayphics_quote_validity_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_days integer;
begin
    if new.valid_until is null then
        select coalesce(ws.quote_validity_days, 14)
        into v_days
        from public.workflow_settings ws
        where ws.id = 1;

        new.valid_until :=
            (coalesce(new.created_at, now()) at time zone 'Africa/Johannesburg')::date
            + coalesce(v_days, 14);
    end if;
    return new;
end;
$$;

revoke all privileges on function public.apply_swayphics_invoice_payment_defaults() from public, anon, authenticated;
revoke all privileges on function public.apply_swayphics_quote_validity_defaults() from public, anon, authenticated;

drop trigger if exists trg_swayphics_invoice_commercial_defaults on public.invoices;
create trigger trg_swayphics_invoice_commercial_defaults
before insert on public.invoices
for each row execute function public.apply_swayphics_invoice_payment_defaults();

drop trigger if exists trg_swayphics_quote_commercial_defaults on public.quotes;
create trigger trg_swayphics_quote_commercial_defaults
before insert on public.quotes
for each row execute function public.apply_swayphics_quote_validity_defaults();

-- Audit setting changes by field name only: never store previous/new values,
-- payment details, template bodies, or other sensitive configuration content.
create table if not exists public.admin_settings_audit_log (
    id bigint generated always as identity primary key,
    actor_id uuid,
    setting_area text not null,
    changed_fields jsonb not null default '[]'::jsonb
        check (jsonb_typeof(changed_fields) = 'array'),
    created_at timestamptz not null default now()
);

alter table public.admin_settings_audit_log enable row level security;
revoke all on table public.admin_settings_audit_log from public, anon;
grant select on table public.admin_settings_audit_log to authenticated;

drop policy if exists "Swayphics admins can read settings audit history"
    on public.admin_settings_audit_log;
create policy "Swayphics admins can read settings audit history"
on public.admin_settings_audit_log
for select to authenticated
using (
    public.is_swayphics_admin()
    and (
        actor_id = (select auth.uid())
        or public.is_swayphics_owner()
    )
);

create or replace function public.audit_swayphics_settings_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_old jsonb;
    v_new jsonb;
    v_changed jsonb;
begin
    v_new := to_jsonb(new);
    if tg_op = 'UPDATE' then
        v_old := to_jsonb(old);
    else
        v_old := '{}'::jsonb;
    end if;

    select coalesce(jsonb_agg(e.key order by e.key), '[]'::jsonb)
    into v_changed
    from jsonb_each(v_new) e
    where e.key not in (
        'id', 'user_id', 'created_at', 'updated_at', 'updated_by'
    )
      and (
          tg_op = 'INSERT'
          or (v_old -> e.key) is distinct from e.value
      );

    if jsonb_array_length(v_changed) > 0 then
        insert into public.admin_settings_audit_log (
            actor_id, setting_area, changed_fields
        )
        values (auth.uid(), tg_table_name, v_changed);
    end if;

    return new;
end;
$$;

revoke all privileges on function public.audit_swayphics_settings_change() from public, anon, authenticated;

drop trigger if exists trg_audit_swayphics_workflow_settings on public.workflow_settings;
create trigger trg_audit_swayphics_workflow_settings
after insert or update on public.workflow_settings
for each row execute function public.audit_swayphics_settings_change();

drop trigger if exists trg_audit_swayphics_invoice_settings on public.invoice_settings;
create trigger trg_audit_swayphics_invoice_settings
after insert or update on public.invoice_settings
for each row execute function public.audit_swayphics_settings_change();

do $$
begin
    if to_regclass('public.admin_notification_preferences') is not null then
        execute 'drop trigger if exists trg_audit_swayphics_admin_notification_preferences on public.admin_notification_preferences';
        execute 'create trigger trg_audit_swayphics_admin_notification_preferences after insert or update on public.admin_notification_preferences for each row execute function public.audit_swayphics_settings_change()';
    end if;
    if to_regclass('public.admin_dashboard_preferences') is not null then
        execute 'drop trigger if exists trg_audit_swayphics_admin_dashboard_preferences on public.admin_dashboard_preferences';
        execute 'create trigger trg_audit_swayphics_admin_dashboard_preferences after insert or update on public.admin_dashboard_preferences for each row execute function public.audit_swayphics_settings_change()';
    end if;
    if to_regclass('public.communication_templates') is not null then
        execute 'drop trigger if exists trg_audit_swayphics_communication_templates on public.communication_templates';
        execute 'create trigger trg_audit_swayphics_communication_templates after insert or update on public.communication_templates for each row execute function public.audit_swayphics_settings_change()';
    end if;
end;
$$;

-- Expose only a bounded, allowlisted view of scheduled-job health to active admins.
create or replace function public.get_swayphics_automation_status()
returns table (
    job_name text,
    schedule text,
    active boolean,
    last_run timestamptz,
    last_status text,
    last_message text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
    if auth.uid() is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics admin access required.';
    end if;

    return query
    select
        j.jobname::text,
        j.schedule::text,
        j.active,
        run.start_time,
        run.status::text,
        run.return_message::text
    from cron.job j
    left join lateral (
        select d.start_time, d.status, d.return_message
        from cron.job_run_details d
        where d.jobid = j.jobid
        order by d.start_time desc
        limit 1
    ) run on true
    where j.jobname in (
        'swayphics-stale-lead-followups',
        'swayphics-invoice-status-refresh',
        'swayphics-leads-due-today',
        'swayphics-quote-expiry-reminders'
    )
    order by j.jobname;
end;
$$;

revoke all privileges on function public.get_swayphics_automation_status() from public, anon;
grant execute on function public.get_swayphics_automation_status() to authenticated;
create or replace function public.get_swayphics_automation_run_history(p_limit integer default 10)
returns table (
    run_id bigint,
    job_name text,
    started_at timestamptz,
    finished_at timestamptz,
    duration_ms bigint,
    run_status text,
    result_summary text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_limit integer := coalesce(p_limit, 10);
begin
    if auth.uid() is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics admin access required.';
    end if;

    if v_limit < 1 or v_limit > 20 then
        raise exception 'Automation run history limit must be between 1 and 20 per job.';
    end if;

    return query
    with ranked_runs as (
        select
            d.runid::bigint as run_id,
            j.jobname::text as job_name,
            d.start_time as started_at,
            d.end_time as finished_at,
            d.status::text as run_status,
            row_number() over (
                partition by j.jobid
                order by d.start_time desc, d.runid desc
            ) as job_run_rank
        from cron.job_run_details d
        join cron.job j on j.jobid = d.jobid
        where j.jobname in (
            'swayphics-stale-lead-followups',
            'swayphics-invoice-status-refresh',
            'swayphics-leads-due-today',
            'swayphics-quote-expiry-reminders'
        )
    )
    select
        r.run_id,
        r.job_name,
        r.started_at,
        r.finished_at,
        case
            when r.finished_at is null then null::bigint
            else round(extract(epoch from (r.finished_at - r.started_at)) * 1000)::bigint
        end,
        r.run_status,
        case r.run_status
            when 'succeeded' then 'Completed successfully.'
            when 'failed' then 'Failed. Review Supabase job logs for details.'
            when 'running' then 'Currently running.'
            else 'An unrecognised run status was recorded.'
        end
    from ranked_runs r
    where r.job_run_rank <= v_limit
    order by r.started_at desc, r.run_id desc;
end;
$$;

revoke all privileges on function public.get_swayphics_automation_run_history(integer)
    from public, anon, service_role;
grant execute on function public.get_swayphics_automation_run_history(integer)
    to authenticated;

-- Project delivery defaults: existing projects remain unchanged.
create or replace function public.validate_swayphics_project_task_template()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    v_item jsonb;
    v_title text;
    v_offset_text text;
    v_priority text;
begin
    if jsonb_array_length(new.default_project_task_template) > 25 then
        raise exception 'A project task template may contain at most 25 tasks.';
    end if;

    for v_item in
        select item.value
        from jsonb_array_elements(new.default_project_task_template) as item(value)
    loop
        if jsonb_typeof(v_item) <> 'object' then
            raise exception 'Each project task template entry must be an object.';
        end if;

        v_title := btrim(coalesce(v_item ->> 'title', ''));
        v_offset_text := coalesce(v_item ->> 'due_offset_days', '');
        v_priority := coalesce(v_item ->> 'priority', 'medium');

        if length(v_title) < 1 or length(v_title) > 120 then
            raise exception 'Project task titles must contain 1 to 120 characters.';
        end if;
        if v_offset_text !~ '^(0|[1-9][0-9]{0,2})$' then
            raise exception 'Task due offsets must be whole days from 0 to 365.';
        end if;
        if v_offset_text::integer > 365 then
            raise exception 'Task due offsets must be whole days from 0 to 365.';
        end if;
        if v_priority not in ('low', 'medium', 'high', 'urgent') then
            raise exception 'Task priority must be low, medium, high, or urgent.';
        end if;
    end loop;

    return new;
end;
$$;

revoke all privileges on function public.validate_swayphics_project_task_template()
    from public, anon, authenticated, service_role;

drop trigger if exists trg_validate_swayphics_project_task_template on public.workflow_settings;
create trigger trg_validate_swayphics_project_task_template
before insert or update of default_project_task_template on public.workflow_settings
for each row execute function public.validate_swayphics_project_task_template();

create or replace function public.apply_swayphics_project_due_date_default()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_days integer;
begin
    if new.due_date is null then
        select coalesce(ws.default_project_duration_days, 14)
        into v_days
        from public.workflow_settings ws
        where ws.id = 1;

        new.due_date :=
            (coalesce(new.created_at, now()) at time zone 'Africa/Johannesburg')::date
            + coalesce(v_days, 14);
    end if;

    return new;
end;
$$;

create or replace function public.create_swayphics_project_default_tasks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_template jsonb;
    v_item jsonb;
    v_start_date date := (coalesce(new.created_at, now()) at time zone 'Africa/Johannesburg')::date;
    v_title text;
    v_offset integer;
    v_priority text;
begin
    select coalesce(ws.default_project_task_template, '[]'::jsonb)
    into v_template
    from public.workflow_settings ws
    where ws.id = 1;

    if v_template is null or jsonb_array_length(v_template) = 0 then
        return new;
    end if;

    for v_item in
        select item.value
        from jsonb_array_elements(v_template) as item(value)
    loop
        v_title := btrim(coalesce(v_item ->> 'title', ''));
        v_offset := (v_item ->> 'due_offset_days')::integer;
        v_priority := coalesce(v_item ->> 'priority', 'medium');

        insert into public.tasks (
            title, description, assigned_to, client_id, project_id,
            priority, status, due_date
        )
        values (
            v_title,
            'Created from the default Swayphics project checklist.',
            new.assigned_to,
            new.client_id,
            new.id,
            v_priority,
            'todo',
            v_start_date + v_offset
        );
    end loop;

    return new;
end;
$$;

revoke all privileges on function public.apply_swayphics_project_due_date_default()
    from public, anon, authenticated, service_role;
revoke all privileges on function public.create_swayphics_project_default_tasks()
    from public, anon, authenticated, service_role;

drop trigger if exists trg_swayphics_project_due_date_default on public.client_projects;
create trigger trg_swayphics_project_due_date_default
before insert on public.client_projects
for each row execute function public.apply_swayphics_project_due_date_default();

drop trigger if exists trg_swayphics_project_default_tasks on public.client_projects;
create trigger trg_swayphics_project_default_tasks
after insert on public.client_projects
for each row execute function public.create_swayphics_project_default_tasks();

notify pgrst, 'reload schema';

-- Fixed two-stage lead follow-ups: two South African business days from
-- contact, then two business days from completion of attempt one.
-- Weekdays only (Monday-Friday) in the South African local calendar.
create or replace function public.swayphics_add_business_days(p_start_date date,p_days integer)
returns date language plpgsql immutable strict set search_path = '' as $$
declare v_date date := p_start_date; v_remaining integer := p_days;
begin
    if p_days < 0 then raise exception 'Business-day offsets cannot be negative.'; end if;
    while v_remaining > 0 loop
        v_date := v_date + 1;
        if extract(isodow from v_date) between 1 and 5 then v_remaining := v_remaining - 1; end if;
    end loop;
    return v_date;
end;
$$;
revoke all privileges on function public.swayphics_add_business_days(date,integer)
from public,anon,authenticated,service_role;


-- Persist a two-attempt sequence against each lead's actual follow-up records.
alter table public.follow_ups add column if not exists automation_sequence smallint;

-- Legacy first-contact tasks were internal reminders, not completed outreach.
update public.follow_ups set status='skipped',completed_at=null,automation_sequence=null
where coalesce(note,'') like 'Automatic first-contact task:%';

-- Sequence existing, genuine pending/completed lead follow-ups in historical order.
with ranked as (
    select f.id,row_number() over(partition by f.lead_id order by f.created_at,f.id) as attempt_number
    from public.follow_ups f
    where f.lead_id is not null and f.status in ('pending','completed')
      and f.automation_sequence is null
)
update public.follow_ups f set automation_sequence=ranked.attempt_number::smallint
from ranked where f.id=ranked.id and ranked.attempt_number between 1 and 2;

-- Retire historical pending reminders beyond the two-attempt cap.
with ranked as (
    select f.id,row_number() over(partition by f.lead_id order by f.created_at,f.id) as attempt_number
    from public.follow_ups f
    where f.lead_id is not null and f.status in ('pending','completed')
)
update public.follow_ups f set status='skipped',completed_at=null
from ranked where f.id=ranked.id and ranked.attempt_number>2 and f.status='pending';

alter table public.follow_ups drop constraint if exists follow_ups_automation_sequence_check;
alter table public.follow_ups add constraint follow_ups_automation_sequence_check
check (automation_sequence is null or automation_sequence in (1,2));
create unique index if not exists follow_ups_lead_automation_sequence_uidx
on public.follow_ups(lead_id,automation_sequence)
where lead_id is not null and automation_sequence is not null;
create unique index if not exists follow_ups_one_pending_per_lead_idx
on public.follow_ups(lead_id) where lead_id is not null and status='pending';

-- If two real attempts have already been completed, close the historical lead.
update public.leads l set status='lost',next_follow_up=null,updated_at=now()
where l.status not in ('won','lost','not interested')
  and (select count(*) from public.follow_ups f where f.lead_id=l.id and f.status='completed')>=2;

-- A completed first follow-up represents a real contact attempt. Ensure
-- older records in that state are active contacted leads, not untouched New leads.
update public.leads l
set status='contacted',updated_at=now()
where l.status='new'
  and exists (
      select 1 from public.follow_ups f
      where f.lead_id=l.id
        and f.automation_sequence=1
        and f.status='completed'
  );

-- Backfill the next due date from initial contact or completion of follow-up one.
update public.leads l
set next_follow_up=coalesce(
    (select public.swayphics_add_business_days((f.completed_at at time zone 'Africa/Johannesburg')::date,2)
     from public.follow_ups f
     where f.lead_id=l.id and f.automation_sequence=1 and f.status='completed'
     order by f.created_at desc limit 1),
    public.swayphics_add_business_days((l.last_contacted_at at time zone 'Africa/Johannesburg')::date,2)
),updated_at=now()
where l.status in ('contacted','interested','proposal sent','negotiating','follow-up')
  and (l.last_contacted_at is not null or exists (
      select 1 from public.follow_ups f where f.lead_id=l.id
      and f.automation_sequence=1 and f.status='completed'));

-- Keep old settings columns for compatibility, but pin them to the new policy.
update public.workflow_settings set lead_no_response_days=2,followup_stage_days='{}'::jsonb,
max_followup_attempts=2 where id=1;

create or replace function innerme_private.assign_swayphics_followup_sequence()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_lead_status text; v_next_sequence integer;
begin
    if new.status='skipped' then new.automation_sequence:=null; return new; end if;
    if new.lead_id is null or new.status not in ('pending','completed') then return new; end if;
    if new.status='completed' then new.completed_at:=coalesce(new.completed_at,now()); end if;
    if new.automation_sequence is not null then return new; end if;

    select l.status into v_lead_status from public.leads l where l.id=new.lead_id for update;
    if not found then raise exception 'The lead for this follow-up could not be found.'; end if;
    if v_lead_status in ('won','lost','not interested') then
        raise exception 'A closed or disqualified lead cannot receive another follow-up.';
    end if;
    select coalesce(max(f.automation_sequence),0)+1 into v_next_sequence
    from public.follow_ups f where f.lead_id=new.lead_id and f.automation_sequence is not null;
    if v_next_sequence>2 then raise exception 'This lead has reached the maximum of two follow-ups.'; end if;
    new.automation_sequence:=v_next_sequence::smallint;
    return new;
end;
$$;
revoke all privileges on function innerme_private.assign_swayphics_followup_sequence()
from public,anon,authenticated,service_role;
drop trigger if exists trg_assign_swayphics_followup_sequence on public.follow_ups;
create trigger trg_assign_swayphics_followup_sequence
before insert or update on public.follow_ups
for each row execute function innerme_private.assign_swayphics_followup_sequence();

create or replace function innerme_private.apply_swayphics_followup_completion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_completed_at timestamptz;
begin
    if new.lead_id is null or new.status<>'completed' then return new; end if;
    if tg_op='UPDATE' and old.status='completed'
       and old.completed_at is not distinct from new.completed_at then return new; end if;
    v_completed_at:=coalesce(new.completed_at,now());

    if new.automation_sequence=1 then
        update public.leads l
        set last_contacted_at=v_completed_at,
            status=case when status='new' then 'contacted' else status end,
            next_follow_up=public.swayphics_add_business_days(
                (v_completed_at at time zone 'Africa/Johannesburg')::date,2),
            updated_at=now()
        where l.id=new.lead_id and l.status not in ('won','lost','not interested');
    elsif new.automation_sequence=2 then
        update public.leads l
        set status='lost',last_contacted_at=v_completed_at,next_follow_up=null,updated_at=now()
        where l.id=new.lead_id and l.status not in ('won','lost','not interested');
    end if;
    return new;
end;
$$;
revoke all privileges on function innerme_private.apply_swayphics_followup_completion()
from public,anon,authenticated,service_role;
drop trigger if exists trg_apply_swayphics_followup_completion on public.follow_ups;
create trigger trg_apply_swayphics_followup_completion
after insert or update of status,completed_at on public.follow_ups
for each row execute function innerme_private.apply_swayphics_followup_completion();

create or replace function innerme_private.skip_swayphics_terminal_lead_followups()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if new.status in ('won','lost','not interested') and old.status is distinct from new.status then
        update public.follow_ups f set status='skipped',completed_at=null,automation_sequence=null
        where f.lead_id=new.id and f.status='pending';
    end if;
    return new;
end;
$$;
revoke all privileges on function innerme_private.skip_swayphics_terminal_lead_followups()
from public,anon,authenticated,service_role;
drop trigger if exists trg_skip_swayphics_terminal_lead_followups on public.leads;
create trigger trg_skip_swayphics_terminal_lead_followups
after update of status on public.leads
for each row execute function innerme_private.skip_swayphics_terminal_lead_followups();


-- Start the follow-up clock on first recorded contact only.
create or replace function public.touch_swayphics_lead_contacted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if new.status in ('contacted','interested','proposal sent','negotiating','follow-up')
       and new.last_contacted_at is null then
        new.last_contacted_at := now();
        new.next_follow_up := public.swayphics_add_business_days(
            (new.last_contacted_at at time zone 'Africa/Johannesburg')::date,2);
    end if;
    return new;
end;
$$;
drop trigger if exists trg_touch_swayphics_lead_contacted on public.leads;
create trigger trg_touch_swayphics_lead_contacted
before insert or update of status on public.leads
for each row execute function public.touch_swayphics_lead_contacted();


create or replace function public.ensure_swayphics_next_followup_date()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if new.last_contacted_at is not null
       and new.status in ('contacted','interested','proposal sent','negotiating','follow-up')
       and (
           tg_op = 'INSERT'
           or new.last_contacted_at is distinct from old.last_contacted_at
           or (tg_op = 'UPDATE'
               and new.next_follow_up is not distinct from old.next_follow_up
               and new.status is distinct from old.status)
       ) then
        new.next_follow_up := public.swayphics_add_business_days(
            (new.last_contacted_at at time zone 'Africa/Johannesburg')::date,2);
    end if;
    return new;
end;
$$;
revoke all privileges on function public.ensure_swayphics_next_followup_date()
from public,anon,authenticated,service_role;
drop trigger if exists trg_z_ensure_swayphics_next_followup_date on public.leads;
create trigger trg_z_ensure_swayphics_next_followup_date
before insert or update on public.leads
for each row execute function public.ensure_swayphics_next_followup_date();


-- Recalculate the clock from real outbound contact or the manual contact mark.
create or replace function public.recalculate_swayphics_lead_contact_clock(p_lead_id uuid)
returns public.leads language plpgsql security definer set search_path = public as $$
declare v_lead public.leads%rowtype; v_latest_contact timestamptz;
begin
    select * into v_lead from public.leads where id=p_lead_id for update;
    if not found then raise exception 'Lead could not be found.'; end if;

    select max(contacted_at) into v_latest_contact
    from public.communication_logs
    where lead_id=p_lead_id and lower(coalesce(direction,''))='outbound';
    v_latest_contact := greatest(
        coalesce(v_latest_contact,'epoch'::timestamptz),
        coalesce(v_lead.contacted_manually_at,'epoch'::timestamptz));

    if v_latest_contact='epoch'::timestamptz then
        update public.follow_ups set status='skipped',completed_at=null,automation_sequence=null
        where lead_id=p_lead_id and status='pending' and automation_sequence is not null;
        update public.leads set last_contacted_at=null,next_follow_up=null,updated_at=now()
        where id=p_lead_id returning * into v_lead;
        return v_lead;
    end if;

    update public.leads
    set last_contacted_at=v_latest_contact,
        next_follow_up=public.swayphics_add_business_days(
            (v_latest_contact at time zone 'Africa/Johannesburg')::date,2),
        status=case when status='new' then 'contacted' else status end,
        updated_at=now()
    where id=p_lead_id returning * into v_lead;
    return v_lead;
end;
$$;
revoke all on function public.recalculate_swayphics_lead_contact_clock(uuid) from public;
grant execute on function public.recalculate_swayphics_lead_contact_clock(uuid) to authenticated;


-- Central dashboard control for explicitly marking a lead as contacted.
create or replace function public.set_swayphics_lead_manual_contact(p_lead_id uuid,p_contacted boolean)
returns public.leads language plpgsql security definer set search_path = public as $$
declare v_lead public.leads%rowtype; v_now timestamptz := now();
begin
    if not public.is_swayphics_admin() then raise exception 'Active Swayphics admin access required.'; end if;
    select * into v_lead from public.leads where id=p_lead_id for update;
    if not found then raise exception 'Lead could not be found.'; end if;

    if p_contacted then
        if v_lead.status in ('won','lost','not interested') then
            raise exception 'A closed lead must be reactivated before it can be marked contacted.';
        end if;
        update public.leads
        set contacted_manually=true,contacted_manually_at=v_now,contacted_manually_by=auth.uid(),
            last_contacted_at=v_now,
            next_follow_up=public.swayphics_add_business_days((v_now at time zone 'Africa/Johannesburg')::date,2),
            status=case when status='new' then 'contacted' else status end,updated_at=v_now
        where id=p_lead_id returning * into v_lead;
    else
        update public.leads
        set contacted_manually=false,contacted_manually_at=null,contacted_manually_by=null,updated_at=v_now
        where id=p_lead_id returning * into v_lead;
        select public.recalculate_swayphics_lead_contact_clock(p_lead_id) into v_lead;
    end if;
    return v_lead;
end;
$$;
revoke all on function public.set_swayphics_lead_manual_contact(uuid,boolean) from public;
grant execute on function public.set_swayphics_lead_manual_contact(uuid,boolean) to authenticated;


-- Run an idempotent sequence: first attempt after contact, second after
-- the first attempt is completed. Untouched leads are deliberately excluded.
create or replace function innerme_private.process_swayphics_stale_leads_internal()
returns integer language plpgsql security definer set search_path = '' as $$
declare
    v_created integer:=0; v_inserted integer:=0; v_assigned_to uuid;
    v_sequence smallint; v_due_date date; v_first_completed_at timestamptz;
    v_today date:=(now() at time zone 'Africa/Johannesburg')::date;
    v_lead public.leads%rowtype;
begin
    for v_lead in
        select l.* from public.leads l
        where l.status in ('contacted','interested','proposal sent','negotiating','follow-up')
          and l.last_contacted_at is not null
          and not exists (select 1 from public.follow_ups f
                          where f.lead_id=l.id and f.status='pending')
          and (
              (not exists (select 1 from public.follow_ups f
                           where f.lead_id=l.id and f.automation_sequence=1
                             and f.status in ('pending','completed'))
               and not exists (select 1 from public.follow_ups f
                               where f.lead_id=l.id and f.automation_sequence=2
                                 and f.status in ('pending','completed')))
              or
              (exists (select 1 from public.follow_ups f
                       where f.lead_id=l.id and f.automation_sequence=1 and f.status='completed')
               and not exists (select 1 from public.follow_ups f
                               where f.lead_id=l.id and f.automation_sequence=2
                                 and f.status in ('pending','completed')))
          )
        order by l.last_contacted_at,l.id
        for update of l skip locked
    loop
        select f.completed_at into v_first_completed_at
        from public.follow_ups f
        where f.lead_id=v_lead.id and f.automation_sequence=1 and f.status='completed'
        order by f.created_at desc limit 1;

        if v_first_completed_at is null then
            v_sequence:=1;
            v_due_date:=public.swayphics_add_business_days(
                (v_lead.last_contacted_at at time zone 'Africa/Johannesburg')::date,2);
        else
            v_sequence:=2;
            v_due_date:=public.swayphics_add_business_days(
                (v_first_completed_at at time zone 'Africa/Johannesburg')::date,2);
        end if;
        if v_due_date>v_today then continue; end if;

        select coalesce(
            (select au.user_id from public.admin_users au
             where au.user_id=v_lead.assigned_to and au.active=true limit 1),
            (select au.user_id from public.admin_users au where au.active=true
             order by case when au.role='owner' then 0 else 1 end,au.user_id limit 1)
        ) into v_assigned_to;

        insert into public.follow_ups(
            lead_id,assigned_to,scheduled_for,channel,status,note,automation_sequence
        ) values (
            v_lead.id,v_assigned_to,v_due_date,
            case when nullif(trim(v_lead.email),'') is not null then 'Email'
                 when nullif(trim(v_lead.phone),'') is not null then 'Phone'
                 else 'Other' end,
            'pending',
            case when v_sequence=1
                 then 'Automatic follow-up 1 of 2: due two business days after contact. Complete only after the outreach attempt has been made.'
                 else 'Automatic follow-up 2 of 2: due two business days after follow-up 1 was completed. Complete only after the outreach attempt has been made.'
            end,
            v_sequence
        ) on conflict do nothing;

        get diagnostics v_inserted=row_count;
        v_created:=v_created+v_inserted;
        if v_inserted>0 then
            update public.leads set next_follow_up=v_due_date,updated_at=now()
            where id=v_lead.id;
        end if;
    end loop;
    return v_created;
end;
$$;
revoke all privileges on function innerme_private.process_swayphics_stale_leads_internal()
from public,anon,authenticated,service_role;


drop trigger if exists trg_complete_swayphics_first_contact_followups on public.leads;
drop function if exists innerme_private.complete_swayphics_first_contact_followups_on_status_change();

create or replace function public.process_swayphics_stale_leads()
returns integer language plpgsql security definer set search_path = '' as $$
begin
    if auth.uid() is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics admin access required.';
    end if;
    return innerme_private.process_swayphics_stale_leads_internal();
end;
$$;
revoke all privileges on function public.process_swayphics_stale_leads()
from public,anon,service_role;
grant execute on function public.process_swayphics_stale_leads() to authenticated;
notify pgrst,'reload schema';
