from pathlib import Path
from pglast import parse_sql

files = [
    Path("supabase/migrations/20261128090000_lead_proposal_revision_history.sql"),
    Path("supabase/migrations/20261128100000_swayphics_quote_pricing_engine.sql"),
    Path("supabase/tests/quote-pricing-engine-baseline.sql"),
    Path("supabase/migrations/20261209105051_swayphics_admin_service_catalogue_pricing_sync.sql"),
    Path("supabase/migrations/20261209110000_swayphics_business_launch_package_pricing.sql"),
    Path("supabase/tests/service-catalogue-pricing-sync-fixture.sql"),
    Path("supabase/tests/service-catalogue-pricing-sync.test.sql"),
    Path("supabase/tests/quote-pricing-engine.test.sql"),
]
for path in files:
    parse_sql(path.read_text(encoding="utf-8"))
    print(f"PostgreSQL syntax OK: {path}")
