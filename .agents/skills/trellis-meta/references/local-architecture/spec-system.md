# Local Spec System

`.trellis/spec/` is the user's project-specific engineering spec library. Trellis is not about making AI memorize conventions; it injects relevant specs or requires the AI to read them at the right time.

## Directory Model

TraceFlow's single-repository structure:

```text
.trellis/spec/
├── index.md
├── engineering/
│   ├── architecture.md
│   └── verification.md
├── frontend/index.md
├── product/capabilities.md
└── guides/index.md
```

A common monorepo structure:

```text
.trellis/spec/
├── cli/
│   ├── backend/
│   │   ├── index.md
│   │   └── ...
│   └── unit-test/
│       ├── index.md
│       └── ...
├── docs-site/
│   └── docs/
│       ├── index.md
│       └── ...
└── guides/
    ├── index.md
    └── ...
```

`.trellis/spec/index.md` maps the current layers. `frontend/index.md` contains the frontend checklists; engineering and product guidance is in topic files.

## Package Configuration

`.trellis/config.yaml` can declare packages:

```yaml
packages:
  cli:
    path: packages/cli
  docs-site:
    path: docs-site
    type: submodule
default_package: cli
```

The AI can run:

```bash
python3 ./.trellis/scripts/get_context.py --mode packages
```

This command lists packages and spec layers for the current project. Use this output as the reference when configuring context JSONL.

## How Specs Enter Tasks

For sub-agent dispatch, Phase 1.3 writes relevant specs into `implement.jsonl` / `check.jsonl`:

```jsonl
{"file": ".trellis/spec/engineering/architecture.md", "reason": "Architecture and data boundaries"}
{"file": ".trellis/spec/engineering/verification.md", "reason": "Project verification commands"}
```

Sub-agents or platform preludes read these JSONL files. In Codex inline mode, the main agent reads relevant specs directly and JSONL curation is skipped.

## What Specs Should Contain

Specs should contain executable engineering conventions for the project, not generic best practices:

- Where files should live.
- How error handling should be expressed.
- Input/output contracts for APIs, hooks, and commands.
- Patterns that are forbidden.
- Cases that require tests.
- Project-specific pitfalls and how to avoid them.

Record accepted implementation behavior in `.trellis/spec/` when useful. Propose new project-wide rules for human confirmation before adding them.

## Local Customization Points

| Need | Edit location |
| --- | --- |
| Add a new spec layer | `.trellis/spec/index.md` and corresponding guidance files. |
| Change monorepo spec mapping | `packages` / `default_package` / `spec_scope` in `.trellis/config.yaml`. |
| Change which specs AI reads before implementation | `trellis-before-dev` in Codex inline mode, or the task's `implement.jsonl` in sub-agent mode. |
| Change which specs AI reads during checking | `trellis-check` in Codex inline mode, or the task's `check.jsonl` in sub-agent mode. |
| Change when specs should be updated | Phase 3.3 in `.trellis/workflow.md` and the `trellis-update-spec` skill. |

## Boundaries

`.trellis/spec/` is the user's project specification, not a permanent copy of Trellis built-in templates. The AI should encourage the user to update it according to the actual project code instead of treating Trellis default templates as immutable documents.
