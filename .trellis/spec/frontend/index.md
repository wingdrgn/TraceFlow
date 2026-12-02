# Frontend and route contracts

TraceFlow uses Next.js App Router. Pages under `src/app/(app)/` render on the server by default; interactive components live in `src/components/`.

## Pre-development checklist

1. Read `.trellis/spec/index.md` and the affected product capability.
2. Inspect the page, feature component, query, and action before editing.
3. Check Chinese and English messages in `src/lib/i18n/messages/`.

## Working rules

- Reuse `src/components/ui/` and existing feature components.
- Keep database access in server code. Writes use Server Actions with authorization and audit logging.
- Preserve locale selection and route URLs. Stored business content remains in its original language.
- Use `getI18n()` on the server and `useI18n()` in client components.

## Quality check

- Check both locales for changed UI text, including feedback and validation.
- Check form, page state, and permissions for affected routes.
- For a fixed-height grid or flex page with an internal scroll pane, set the shrinking track to `minmax(0,1fr)` and the relevant flex/grid children to `min-h-0`. A parent `overflow-hidden` can hide content even when a descendant has `overflow-y-auto`; confirm `scrollHeight > clientHeight`, scroll position changes, and the composer remains in view on desktop and a narrow viewport.
- When changing page styling or layout on a running Next dev server, verify the user's browser reloads the page with applied CSS and that the page's linked stylesheet returns HTTP 200 via `node scripts/check-dev-css.mjs`. HTML and server rendering checks alone do not verify static asset delivery.
- Run checks from `../engineering/verification.md` relevant to the change.
