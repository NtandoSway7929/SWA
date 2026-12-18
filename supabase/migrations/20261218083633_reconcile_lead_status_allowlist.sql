-- Reconcile the leads status constraint with the production status contract.
-- This preserves all ten supported lead statuses.

ALTER TABLE public.leads
  DROP CONSTRAINT IF EXISTS leads_status_check,
  ADD CONSTRAINT leads_status_check
  CHECK (
    status IN (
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
