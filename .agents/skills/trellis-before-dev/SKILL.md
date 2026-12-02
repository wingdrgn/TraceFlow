---
name: trellis-before-dev
description: "Discovers and injects project-specific coding guidelines from .trellis/spec/ before implementation begins. Reads spec indexes, pre-development checklists, and shared thinking guides for the target package. Use when starting a new coding task, before writing any code, switching to a different package, or needing to refresh project conventions and standards."
---

Read the relevant development guidelines before starting your task.

Execute these steps:

1. **Discover the project's spec layers**:
   ```bash
   python3 ./.trellis/scripts/get_context.py --mode packages
   ```

2. **Identify which specs apply** from `.trellis/spec/index.md`. TraceFlow is a single-repository project with `engineering`, `frontend`, and `product` layers.

3. **Read the relevant files** listed by the project index:
   ```bash
   cat .trellis/spec/index.md
   ```
   `frontend/index.md` has a pre-development checklist. The engineering and product layers currently have topic files without layer indexes.

4. **Read the specific guidance** relevant to the affected code, including `engineering/architecture.md`, `engineering/verification.md`, `engineering/workspace-runtime.md`, `product/capabilities.md`, or `frontend/index.md` as applicable.

5. **Always read shared guides**:
   ```bash
   cat .trellis/spec/guides/index.md
   ```

6. Understand the coding standards and patterns you need to follow, then proceed with your development plan.

This step is **mandatory** before writing any code.
