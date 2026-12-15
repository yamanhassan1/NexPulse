# Responsive and Accessibility

## Implementation

NexPulse now includes:

- A responsive Playwright viewport matrix covering 320, 375, 390, 430, 640,
  768, 1024, 1280, 1366, 1440, and 1920 CSS pixels.
- Authenticated dashboard and project-workspace overflow checks.
- Axe WCAG 2 A/AA, WCAG 2.1 AA, WCAG 2.2 AA, and target-size checks on SignIn,
  Dashboard, project workspace, create-project, and theme-gallery states.
- A shared modal focus-trap hook with:
  - Initial focus placement.
  - Tab and Shift+Tab wrapping.
  - Escape closing.
  - Focus restoration to the invoking control.
  - Body scroll locking.
- Dialog integration for create-project, templates, file/folder actions, quick
  open, command palette, and theme gallery.
- 24px minimum Explorer toolbar controls.
- Higher-contrast default dark-theme secondary text and contrast-safe theme
  preview rendering.
- Dialog and control overflow constrained to the dynamic viewport.

## Verification

Automated checks passed for:

- Frontend lint.
- 148 frontend unit tests.
- SignIn axe and viewport matrix.
- Authenticated dashboard axe and mobile overflow.
- Authenticated project workspace axe and mobile overflow.
- Create-project and theme-gallery axe/focus checks.
- Existing terminal, file, ownership, and reconnect browser flows.

Automated accessibility checks do not replace screen-reader testing. Manual
VoiceOver/NVDA/JAWS verification remains a release-level acceptance step.
