# Platform adapters

This is target directory scaffolding. Current identity, permissions, audit, SQLite, and file-storage code remains under `src/lib`.

These folders contain technical adapters shared by business modules and Agent execution. Workspace membership and domain resource rules remain in the owning business modules. The future PostgreSQL, Worker, queue, and object-store plan is not implemented by these folders. See [the module architecture](../../docs/project-module-architecture.md).
