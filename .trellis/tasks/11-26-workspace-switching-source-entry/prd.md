# Workspace 与资料底座

## Goal

在保留 SHOP 数据的前提下，提供可切换、可创建且真正隔离的 Workspace，并让用户在当前 Workspace 导入本机文件或文件夹快照。原件、版本、解析正文和确定性文本片段持久保存，供 Agent 链路使用。

本任务合并原 Workspace 切换、资料导入产品分析与实现任务，以及资料处理任务中的确定性导入、切块和迁移部分。语义知识构建与问答归入第二个任务。

## Scope

- 沿用 projects 作为 Workspace 身份，使用成员关系和服务端校验的选择状态。PM、Tech、Test、Knowledge、Dashboard 和审计数据随 Workspace 切换；保留 SHOP 与人工知识文档。
- 在 /docs 内增加导入资料视图。浏览器可选择单文件或文件夹、预览相对路径和排除项；每次导入是不可变 SourceVersion。重复快照不生成新版本，变更产生新版本，旧版可读。
- 原始字节默认存于 ~/ctf/traceflowStorge，可用 TRACEFLOW_STORAGE_ROOT 覆盖。SQLite 保存 Source、版本、文件、解析结果、处理版本与片段。支持的 UTF-8 文本/代码按固定版本、文件、行号切块；不支持的格式只保留原件。
- 导入和重处理不发送模型请求。语义构建由用户显式启动，属于第二个任务。首期不含 Git 同步、PDF/DOCX 正文解析、成员邀请或后台同步。
- 产品和存储设计见 docs/source-import-product-design.zh-CN.md、docs/technical-foundation-storage-design.zh-CN.md；隔离设计保留在本目录 design.md。

## Acceptance criteria

- [x] 授权用户可创建、列出和切换 Workspace；新空间为空，SHOP 保持可用。
- [x] 列表、详情、聚合、关联、原件下载和写入按当前 Workspace 隔离；无权选择和跨空间 ID 被拒绝。
- [x] 旧数据库增量迁移成员关系、审计归属和文档 slug 约束；旧连接会重新迁移，重复 key 有明确反馈。
- [x] 当前 Workspace 可上传文件或文件夹、预览和排除文件；原件、解析文本、路径、版本、失败和重新处理结果可查看。
- [x] 完全重复快照不产生新版本；更新保留旧版和稳定引用；失败不替换当前可用版本。
- [x] 所有支持文本生成可追溯片段；旧解析文本可回填，处理版本和覆盖率可查看。
- [x] 中英文本及既有人工文档流程保留；隔离验证覆盖旧库迁移、路径穿越和跨 Workspace 访问。
- [ ] 在真实浏览器完成桌面与移动端选择器、中英文显示及文件选择上传交互验收。

## Historical verification

以下为原任务记录，合并任务时未重新执行应用测试：

- pnpm typecheck、scripts/verify-workflow.cjs、scripts/verify-source-import.cjs 和 scripts/verify-source-processing.cjs 曾通过。工作流最终记录为 2090 项；导入验证覆盖文本/二进制、重复与更新版本、失败、原件、路径穿越及 Workspace 边界。
- 曾在一次性 SQLite 副本上验证旧库迁移，并回归旧连接和重复 Workspace key。Chrome 中确认空 CTF 空间、重复 key 提示和切回 SHOP。/docs、资料列表和上传页曾只读浏览；真实文件选择上传和移动端交互仍待验收。
- 资料处理验证覆盖全量文本切块、固定行号、重复导入不重复处理、旧版本回填和跨空间保护。上轮 pnpm lint、pnpm typecheck 与 pnpm build 通过；本次只整理任务文档。

## Limits

- 文件系统原件与 SQLite 不在单一事务中；使用不可变版本目录、状态和失败清理解释结果。
- 原件和 data/app.db 必须一起备份；Agent checkpoint 还需单独备份。
- PDF/DOCX 等格式目前可下载原件，不解析正文。
