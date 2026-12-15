-- Local-only concurrency fixture. Apply after publisher pgTAP tests and before gateway test.
-- The artificial delay widens the overlap window for two simultaneous publication calls.
begin;

create or replace function funding_publisher_private.poc_delay_publication_audit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform pg_catalog.pg_sleep(1);
  return new;
end;
$function$;

revoke all on function funding_publisher_private.poc_delay_publication_audit()
  from public, anon, authenticated;
grant execute on function funding_publisher_private.poc_delay_publication_audit()
  to service_role;

create trigger funding_publisher_poc_concurrency_delay
before insert on funding_publisher_private.publication_audit
for each row execute function funding_publisher_private.poc_delay_publication_audit();

commit;
