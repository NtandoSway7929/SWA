-- Preserve the timestamp of the latest execution-error attempt so provider
-- cooldowns are calculated from the error event rather than the overall run.
--
-- This migration predates the versioned benchmark base schema. On an empty
-- database there is no results table yet, so the canonical base schema below
-- creates the column. On an existing database, this migration adds it safely.
DO $innerme_execution_error_migration$
BEGIN
  IF pg_catalog.to_regclass('public.innerme_evaluation_results') IS NOT NULL THEN
    ALTER TABLE public.innerme_evaluation_results
      ADD COLUMN IF NOT EXISTS execution_error_at timestamptz;

    COMMENT ON COLUMN public.innerme_evaluation_results.execution_error_at IS
      'Timestamp of the latest retryable execution error for this benchmark case; NULL when the case has no current execution error.';
  END IF;
END;
$innerme_execution_error_migration$;
