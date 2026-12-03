# Optimize Ask conversation UI

## Goal

Make `/ask` conversations easier to read by separating explicit Agent invocation from question text, showing the actual Agent identity, sizing user bubbles to their content, and moving answers and citations ahead of diagnostic details.

## Requirements

- Show a removable Agent chip in the composer and a separate invocation label in sent messages. Keep the existing single-string `POST /api/ask` contract and server validation.
- Resolve reply name and icon from the persisted `agent_ref`. Ordinary LangGraph turns show TraceFlow; `@BA` turns show the BA Agent.
- Allow a controlled per-Agent icon and color in presentation metadata, separate from tool, Skill, and permission configuration.
- Make short user bubbles fit content and bound long content on narrow screens. Keep response text at a stable readable width.
- Place answer and used citations before a collapsed execution trail. Keep run details, route, model and local-fallback information accessible and accurate.
- Improve loading, failure, retry, thread navigation, scrolling, keyboard interaction, mobile layout, screen reader announcements, light/dark themes, and Chinese/English text.

## Acceptance criteria

- [x] Plain and `@BA` turns show the correct identity.
- [x] Agent invocation and question are visibly distinct in composer and sent turns; server validation is unchanged.
- [x] User bubble has content width and bounded long content; 390px browser layout stays within the viewport.
- [x] Completed answers precede execution diagnostics; citations remain tied to the current turn; pending and failed turns show state in place.
- [x] Composer handlers cover Enter, Shift+Enter, Escape, and IME composition. Actual Chinese IME typing was not manually exercised.
- [x] Narrow screen, light/dark theme, focus, and Chinese/English labels were inspected in the browser.
- [x] Relevant Ask verification, lint, typecheck, diff check, and live CSS check passed.

## Technical approach

Use a client-safe, version-keyed Agent presentation map and a reusable identity component. Keep `question` storage and API unchanged. Parse saved question text only for display after `agent_ref` establishes that it was an Agent turn. Keep metadata out of Agent capability contracts. Retain existing ownership and Workspace validation on all Ask routes.

## Decision

The approved Arena design separates command and content with a chip, uses pinned `agent_ref` for identity, and gives answer and citations priority. An inline rich text editor and unrestricted uploaded/remote icons are outside this iteration.

## Out of scope

- User-uploaded icons, new Agent permissions, new Ask routing, data migration, background execution, or synthetic streaming.

## Technical notes

- Existing working tree includes unrelated uncommitted Ask routing work. Preserve it.
- Grounding: `src/components/features/kb/ask-panel.tsx`, `src/lib/ask-conversation.ts`, `src/agent/registry/index.ts`, `src/lib/i18n/messages/kb.ts`, `.trellis/spec/frontend/index.md`, `.trellis/spec/engineering/ask-qa.md`.
- Arena candidates: `/tmp/traceflow-ask-ui-arena-a.md`, `/tmp/traceflow-ask-ui-arena-b.md`. Independent judge chose B and advanced the Agent icon mapping to first phase.

## Verification

- `pnpm lint`: exit 0, 10 pre-existing unused-variable warnings outside changed files.
- `pnpm typecheck`: exit 0.
- `pnpm exec node scripts/verify-ask-conversation.cjs`: passed routing, citation, retry, Agent authorization, owner and Workspace isolation checks.
- `git diff --check`: exit 0.
- `node scripts/check-dev-css.mjs`: CSS HTTP 200.
- Browser: existing `/ask` thread displayed Agent icon and split invocation, compact citations and collapsed execution trail. Composer Agent selection worked. At 390px, the expanded history list and conversation each measured 390px; dark mode toggled and Chinese/English labels rendered. No actual Agent submission was made in the user's live Workspace.
- No-comments review: zero comments or suppressions found in changed source, zero deletions, no open flags.
