begin;

alter table public.newsletter_subscribers
    add column if not exists confirmation_token_hash text,
    add column if not exists confirmation_expires_at timestamptz,
    add column if not exists confirmed_at timestamptz;

alter table public.newsletter_subscribers
    drop constraint if exists newsletter_active_has_token;

alter table public.newsletter_subscribers
    drop constraint if exists newsletter_confirmation_state_check;

alter table public.newsletter_subscribers
    add constraint newsletter_confirmation_state_check
    check (
        (
            status = 'pending'
            and confirmation_token_hash is not null
            and confirmation_expires_at is not null
            and confirmed_at is null
            and unsubscribe_token_hash is not null
        )
        or (
            status = 'active'
            and confirmation_token_hash is null
            and confirmation_expires_at is null
            and confirmed_at is not null
            and unsubscribe_token_hash is not null
        )
        or (
            status = 'unsubscribed'
            and confirmation_token_hash is null
            and confirmation_expires_at is null
            and unsubscribe_token_hash is null
        )
    );

create index if not exists newsletter_subscribers_confirmation_expiry_idx
    on public.newsletter_subscribers (confirmation_expires_at)
    where status = 'pending';

comment on column public.newsletter_subscribers.confirmation_token_hash
    is 'SHA-256 hash of the one-time confirmation token. The raw token is emailed and never stored.';
comment on column public.newsletter_subscribers.confirmation_expires_at
    is 'Confirmation tokens expire after 24 hours.';
comment on column public.newsletter_subscribers.confirmed_at
    is 'Timestamp when the recipient explicitly confirmed the subscription request.';

commit;
