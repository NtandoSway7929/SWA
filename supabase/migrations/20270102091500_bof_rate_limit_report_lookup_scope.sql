-- Forward-only migration: allow report_lookup_ip scope in business_assessment_rate_limits_scope_check
-- Required so POST /api/bof/assessments { action: "lookup_report" } can enforce per-IP rate limits.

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
        'newsletter_email'::text,
        'report_lookup_ip'::text
      ]
    )
  );
