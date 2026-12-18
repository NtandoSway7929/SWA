# InnerMe Memory & Privacy — Manual Accessibility Test

> **Status: TEST PLAN ONLY — NOT EXECUTED**
>
> Automated Chromium and Node checks do not replace manual keyboard, screen-reader or assistive-technology testing. Record actual results only after a reviewer has exercised the exact candidate build.

## 1. Purpose and release boundary

This test plan is for the member-facing `/innerme/memory/` page on the Phase 1 feature branch. Its purpose is to identify interaction, focus, announcement, labelling and reflow problems that automated checks may not detect.

The current implementation is locked to session-only mode. Do not enable persistent memory, change the release-policy row, write real member memory or deploy to production for this assessment. Use a local or approved isolated QA environment and synthetic accounts/data only.

A passing result is not legal approval, a completed PIIA, security sign-off or authorisation to release persistent memory.

## 2. Record the test environment

Complete this record for each test session:

| Field | Record |
|---|---|
| Reviewer | |
| Test date and time (include timezone) | |
| Commit SHA | |
| Test URL and environment | |
| Operating system and version | |
| Browser and exact version | |
| Assistive technology and exact version | |
| Device/input method | |
| Page state tested (signed out / signed in, locked) | |
| Result (pass / fail / blocked) | |
| Evidence reference | |

Run at least one Windows screen-reader pass with NVDA and a supported browser. Where an Apple device is available, run a separate VoiceOver pass with Safari. Do not report one as a substitute for the other.

## 3. Keyboard-only assessment

1. Load the page with the keyboard only. Confirm focus is visible and starts in a predictable place.
2. Press Tab and Shift+Tab through all links, buttons, inputs and controls. Confirm the order follows the visual and logical reading order.
3. Activate the skip link. Confirm it moves focus to the main content target and does not merely scroll the page.
4. Confirm no keyboard trap occurs and that every action can be completed without a pointer.
5. Confirm hidden panels and unavailable actions do not receive keyboard focus.
6. Trigger validation and service errors. Confirm focus remains predictable and the message is discoverable without restarting navigation.

Record any focus loss, unexpected jumps, duplicate focus stops or controls that cannot be reached or activated.

## 4. Screen-reader assessment

### 4.1 Page structure and initial state

1. Navigate by landmarks. Confirm one clear main landmark, a meaningful page heading and correctly named sections.
2. Navigate by headings. Confirm heading levels are hierarchical and labels identify the memory/privacy settings.
3. Navigate by links and buttons. Confirm names describe the action rather than relying on visual position or icon alone.
4. Confirm decorative content is not announced and meaningful text is not hidden from the accessibility tree.

### 4.2 Sign-in state

1. Load the page signed out.
2. Confirm the sign-in prompt is announced and its heading is reachable.
3. Check that the email field has a programmatic label and appropriate input purpose.
4. Check that Google and Facebook buttons have clear accessible names.
5. Submit an invalid or synthetic test request in the isolated environment. Confirm errors and success feedback are announced at the appropriate priority and are associated with the interaction.
6. Confirm a pending sign-in request does not leave controls in a permanently busy or disabled state.

### 4.3 Loading, locked and error states

1. Reload the page and listen for the initial authentication/loading announcement.
2. Confirm loading and completion/error messages are announced once, in a useful order, without repeatedly announcing the whole memory region.
3. Confirm the polite live region is outside the `aria-busy` content region and receives the state change.
4. Confirm the locked/session-only state communicates that persistent memory is not enabled.
5. Confirm unavailable consent and save actions are not presented as actionable controls.
6. Confirm technical release-gate details, internal identifiers and policy codes are not read to the member.

### 4.4 Signed-in state and focus restoration

Using a synthetic member in the isolated QA environment:

1. Sign in and confirm focus moves to the memory settings heading/region.
2. Confirm the region has a meaningful accessible name.
3. Confirm the locked/session-only status is announced clearly.
4. Sign out and confirm focus returns to the sign-in heading or equivalent predictable target.
5. Trigger a controlled error and confirm its message is announced without obscuring the page.

Do not enable real persistent memory or use a real member's saved information for this test.

## 5. Reflow, zoom and visual focus

1. Test at 200% browser zoom and at a narrow mobile viewport.
2. Confirm text and controls remain available without horizontal scrolling for ordinary page content.
3. Confirm focus indicators remain visible against their actual backgrounds.
4. Test Windows High Contrast mode where available; confirm boundaries and focus do not disappear.
5. Confirm text remains readable when users enlarge system text or use browser text-only zoom where supported.
6. Confirm no status, error or instruction is conveyed by colour alone.

Automated contrast results are useful supporting evidence, but they do not assess every rendered state, operating-system theme or user preference.

## 6. Conditional tests for a future enabled-state candidate

These tests are **blocked until** a separately approved isolated QA candidate exists with synthetic data and an approved test policy. They must not be performed against production or by changing the current release gates.

When that candidate is explicitly authorised:

1. Confirm an unchecked consent control is not preselected and the notice can be read before opting in.
2. Confirm consent purpose, notice version and retention information are available in accessible text.
3. Confirm the consent action requires a deliberate user action and produces an announced confirmation.
4. Confirm structured memory entries have accessible labels and values.
5. Confirm export can be initiated and its result is announced.
6. Confirm revoke/delete presents a clearly labelled confirmation dialog, moves focus into it, contains focus while open, supports Escape/cancel where appropriate, and restores focus to the invoking control.
7. Confirm cancellation does not issue deletion.
8. Confirm confirmed deletion provides a clear completion announcement and focus remains in a predictable location after refresh.
9. Confirm the member can understand what is deleted and any backup-retention limitation from the approved notice.

## 7. Defect reporting

For each issue, record:
- Exact commit SHA, browser and assistive-technology versions.
- Page state and the precise steps to reproduce.
- Expected announcement/focus/interaction.
- Actual announcement/focus/interaction.
- Severity and whether a keyboard or screen-reader user is blocked.
- A screenshot or short recording only where it contains no personal or secret data.

Do not attach authentication tokens, real email addresses, member data, private memory values or session identifiers to test evidence.

## 8. Completion criteria

The manual accessibility gate is complete only when:
- A reviewer has run and recorded the Windows/NVDA/browser test on the exact candidate commit.
- A separate VoiceOver/Safari test has been recorded where the supported Apple environment is available, or the absence of that test is explicitly recorded and accepted by the release owner.
- All critical and serious blockers have been fixed and retested.
- The reviewer records the exact tested commit and evidence references.
- The release owner accepts any residual issues in writing.

**Current status:** Not executed. No manual NVDA or VoiceOver results are claimed. The current automated browser smoke remains supporting evidence only.
