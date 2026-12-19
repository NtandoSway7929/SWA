-- Allow the client portal's service-role Edge Function to read client documents.
-- RLS remains enabled; this grant is for the server-side service role only.
grant select on table public.client_documents to service_role;
