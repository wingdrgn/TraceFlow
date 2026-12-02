# Agent 三层目标架构定稿

## Goal

将已讨论的 Agent 技术选型落实为可供后续实施的正式设计，明确 Architecture、Harness、Environment 的职责、接口、代码映射和基础设施。此任务只交付文档。

## Requirements

- 以 PostgreSQL、独立 Node Worker、pg-boss、LangGraph.js 为初期推荐基线，清楚记录选择依据、运行条件和 Temporal 替换条件。
- 明确 Task 与 Agent Run、业务状态与图检查点及队列状态的归属；定义执行身份、能力授权、审批、审计、幂等和恢复契约。
- 设计当前单仓库的目标目录和迁移映射，标明目标目录尚不存在，不迁移代码。
- 列出拟新增、保留、暂缓的 npm 依赖，以及数据库、Worker、队列和本地开发配置。
- 更新 `AGENTS.md`、工程规格索引与现有 Agent Environment 文档，保持当前实现和目标设计的区别。

## Acceptance criteria

- [x] 三层架构、组件关系、状态所有者、运行时序和关键接口均可在目标设计中找到。
- [x] 目录表为每个模块说明职责及现有代码映射，不暗示目标目录已经创建。
- [x] 基础设施清单含依赖名称、引入阶段、运行版本与配置项；无安装或实际配置变更。
- [x] `AGENTS.md` 指向目标架构且保留当前技术栈为现状。
- [x] 文档之间没有相互冲突的目标声明；检查 Markdown 链接与 `git diff --check`。

## Decision

用户已确认先完成架构定稿与记录，暂缓依赖安装、目录落地、模块实现、数据库迁移和现有流程迁移。架构基线沿用上一轮独立方案比较中选定的近期方案。

## Out of scope

- npm 包安装、`package.json` 与锁文件修改。
- PostgreSQL、Worker、队列或容器的实际部署和开发脚本。
- 数据库 schema、应用代码、测试或现有 LangGraph 流程迁移。
- Git 提交与推送。

## Technical notes

- 当前实现依据：`package.json`、`src/lib/agent/`、`src/lib/ask-conversation.ts`、`src/lib/db/schema.ts`、`.trellis/spec/engineering/architecture.md`。
- 现有 `docs/agent-environment.zh-CN.md` 的首阶段运行宿主建议与新目标不同，需标注为历史提案或改为现状说明。
- 官方技术资料：LangGraph PostgresSaver、pg-boss 运行要求、PostgreSQL RLS、Temporal durable execution、pgvector。

## Verification

- `pnpm lint` 通过，0 错误、10 条既有未使用变量警告。
- `pnpm typecheck` 通过。
- 本次新增或更新的本地 Markdown 链接检查通过；`git diff --check` 通过。
- no-comments 审查：新增注释和 suppressions 均为 0，删除建议、`MUST KILL` 与 `REVIEW` 均为 0。
- 未运行数据库、Worker、队列或浏览器验收，因为本任务只修改文档。
