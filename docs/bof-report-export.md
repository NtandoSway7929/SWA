# BOF report export

## Supported exports

The public Business Opportunity Finder provides two export actions after a local manual-review report has been generated:

- **Print / Save as PDF** opens the browser's native print dialog. The BOF print stylesheet lays out the generated report for A4 and hides the rest of the page. The visitor chooses a printer or a local PDF destination in their browser.
- **Download structured JSON** creates a JSON Blob and downloads it through a temporary browser object URL. The filename is generated from a sanitised business display name and the local date.

## JSON envelope

The current report and export schema is version `1.2.0`.

The download contains:

- `export_format` and `export_version` identifiers.
- `exported_at` and `report_generated_at` timestamps.
- The visitor-selected business display name and explicit non-verification status.
- The complete generated report, including evidence classifications, support references, confidence explanations, recommendations, coverage counts and limitations.
- Recommendation evidence links: `evidence_ids` identifies the records directly grouped under a finding, while `supporting_evidence_ids` separately identifies earlier notes referenced by those records. Linked notes may appear under a different finding but remain visible in the same report.
- Reviewer-provided finding labels are preserved alongside collision-resistant finding identifiers so similarly named or truncated labels are not silently merged.
- An export notice that explains the report's provenance and local handling.

The JSON export is intended to retain the structured report for later review or to transfer it manually under the visitor's control. It is not sent to Swayphics.

## Privacy and lifecycle

The export functionality runs entirely in the visitor's browser:

- No network request, backend, database, analytics event or third-party provider is used by the export controls.
- No browser storage API is used to retain the report.
- The JSON file is constructed as an in-memory Blob and its temporary object URL is revoked after the download is initiated.
- Export controls are hidden until a report has been generated.
- Any evidence change, review reset or page exit removes the current report object and export availability from the page.
- Downloaded files are outside BOF's control once saved by the visitor. Visitors should store or share them responsibly because they may contain business details and source URLs they entered.

## Evidence caveats

The export does not strengthen the quality of the underlying evidence. Visitor statements remain visitor-entered and are not independently verified by BOF. A visitor's claim to have personally observed a condition is retained as `SELF-REPORTED`, and inferences remain `INFERRED` with their supporting evidence references. Automated discovery and page retrieval remain unattempted and provider execution remains disabled.

The print output and JSON contain explicit caveats so the exported file is not mistaken for an independently performed website audit or a verified commercial assessment.
