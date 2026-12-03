# Business modules

The requirements module now exposes one read-only traceability service for BA. Most business code remains under `src/app` and `src/lib` until call paths are migrated.

Each module owns its business facts, rules, commands, and queries. Web entry points and Agent Tools call a module's public application service. Modules do not import Agent SDKs or Next.js pages. See [the module architecture](../../docs/project-module-architecture.md).
