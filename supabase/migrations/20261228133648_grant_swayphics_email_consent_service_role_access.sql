-- The Swayphics send-email Edge Function resolves Standard Leads and
-- advances the consent-request state using the service_role client.
-- Restore only the table privileges required for that workflow. RLS remains
-- enabled; service_role bypasses row policies by design, but still needs
-- explicit SQL privileges after table-level revocations.
grant select, update on table public.leads to service_role;
