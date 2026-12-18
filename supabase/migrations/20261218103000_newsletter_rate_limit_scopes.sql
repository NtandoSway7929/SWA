-- Reuse the existing private, atomic business rate-limit store for newsletter abuse controls.
-- The public newsletter Edge Function invokes the RPC with the service-role key.
-- No new rate-limit table or external provider is introduced.

alter table public.business_assessment_rate_limits
    drop constraint if exists business_assessment_rate_limits_scope_check;

alter table public.business_assessment_rate_limits
    add constraint business_assessment_rate_limits_scope_check
    check (
        scope = any (
            array[
                'assessment_ip'::text,
                'contact_ip'::text,
                'contact_email'::text,
                'testimonial_ip'::text,
                'newsletter_ip'::text,
                'newsletter_email'::text
            ]
        )
    );
