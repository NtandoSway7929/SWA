#!/usr/bin/env python3
"""Parse the isolated Storage access-control fixture and pgTAP test with PostgreSQL grammar."""

from pathlib import Path
import sys

from pglast import parse_sql


ROOT = Path(__file__).resolve().parents[1]
FILES = (
    ROOT / "supabase/tests/storage-access-control-baseline.sql",
    ROOT / "supabase/tests/storage-access-control.test.sql",
)


def main() -> int:
    failures = []
    for path in FILES:
        source = path.read_text(encoding="utf-8")
        try:
            statements = parse_sql(source)
        except Exception as exc:
            failures.append((path, str(exc)))
            print(f"FAIL {path.relative_to(ROOT)}: {exc}")
            continue
        print(f"PASS {path.relative_to(ROOT)}: {len(statements)} statements")

    if failures:
        return 1
    print("PostgreSQL grammar validation passed.")
    print("Note: grammar parsing does not replace execution against the disposable Supabase stack.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
