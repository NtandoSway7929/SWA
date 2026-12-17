DO $innerme_reschedule_memory_expiry$
DECLARE
  v_job_id bigint;
BEGIN
  FOR v_job_id IN
    SELECT jobid FROM cron.job WHERE jobname = 'innerme-memory-expiry-daily'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'innerme-memory-expiry-daily',
    '*/15 * * * *',
    'SELECT innerme_memory_private.expire_due_entries();'
  );
END;
$innerme_reschedule_memory_expiry$;
