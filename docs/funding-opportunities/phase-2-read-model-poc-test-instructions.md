# Funding Directory Read-Model POC — Test Instructions

**Status:** disposable proof-of-concept only.  
**Data:** synthetic records only.  
**Production impact:** none; do not run these files against a hosted project.

## Purpose

Validate the first security boundary before designing a production migration:
- private editorial programme records are inaccessible to anonymous and ordinary authenticated roles;
- the public read model is SELECT-only for those roles;
- row-level security returns only records with publication_status = published;
- withdrawn/unpublished rows do not appear in the public result.

## Files

- `supabase/tests/funding-directory-poc-baseline.sql`: creates the isolated schemas/tables, grants and synthetic records.
- `supabase/tests/funding-directory-poc.test.sql`: 18 pgTAP assertions.

## Run locally

Use the repository's established disposable Supabase workflow, not a linked production project:

1. Start a fresh local Supabase stack in a disposable work directory.
2. Obtain its local database connection string from `supabase status -o env`.
3. Apply the baseline with `psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/funding-directory-poc-baseline.sql`.
4. Run the tests with `psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/funding-directory-poc.test.sql`.
5. Confirm all 18 assertions pass, then stop and discard the disposable stack.

Do not link this work directory to the hosted Swayphics project. Never run the fixture against production. The fixture commits its synthetic objects within the disposable database; the test transaction rolls back its assertions, and the entire stack must be discarded after the run.

## What this POC does not validate

- editor/publisher identity and approval workflow;
- secure publishing from private source records into the public read model;
- source evidence and revision history;
- Data API schema exposure configuration;
- browser/API behavior through PostgREST;
- production grants, migration ordering, backups or restore readiness;
- legal/privacy release approval.

The test runner uses the local database owner to inspect fixture records. Anonymous and authenticated access checks explicitly switch database roles. This is a narrow SQL/RLS proof, not production authorization certification.

## Next gate

After this passes in an isolated stack, design and test the publisher workflow separately. It must create a reviewed public snapshot without granting client roles access to private editorial tables. Do not implement that workflow as a broad SECURITY DEFINER function or expose the service-role key to the browser.
