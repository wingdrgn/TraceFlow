# Technical Foundation & Storage Design

> 本文记录资料导入阶段的存储选型。Agent-first 目标架构已在 [Agent 平台目标架构](./agent-platform-architecture.zh-CN.md) 中定稿为 PostgreSQL、独立 Worker 与共享对象存储；下文“按条件迁移 PostgreSQL”的判断只适用于此前单机资料导入阶段，不代表新的 Agent 平台目标。

> 状态：前期技术基线（2026-11-30）。本文记录当前代码事实与后续架构建议，不代表已实现或已批准的功能。本次没有修改应用代码、数据库或依赖。

## 1. 范围、证据与决策边界

本文服务于后续“资料导入”实施拆分，同时评估单人本机开发和团队共用私有服务器。证据以当前 `dev` 工作区代码为准：`package.json`、`src/app/`、`src/lib/`、`scripts/`、`.trellis/spec/` 及本机 `data/app.db` 的只读检查。项目原有 README 和 Trellis 规范仅用于交叉核对，不把目录名、依赖或配置等同于功能已交付。

此前提供的私有 Agent 平台需求文档位于 `/Users/deloitte/ctf/Shoppable-App-Mobile/docs/private-agent-platform-requirements.zh-CN.md`，本次该路径无文件，因此无法逐段重新核对。用户已说明它描述的是方向而非精确功能合同。本文仅采用此前讨论中明确的方向：Workspace 隔离、保存原始资料及来源版本、可定位的引用、可追溯 Agent 执行；文件格式、规模、权限和运维指标仍需业务确认。若原文恢复，应做一次逐项对照，不因其草案措辞直接扩大首期范围。

下文使用 **事实** 表示代码或本机数据库可验证的状态，**建议** 表示设计选择，**待确认** 表示会影响落地的业务/运维决策。

## 2. 当前架构审计（事实）

### 2.1 实际请求与执行链

| 层 | 当前实现 | 证据与限制 |
| --- | --- | --- |
| Web | Next.js 15.5.10 App Router、React 19；Server Components 页面及交互组件 | `package.json`、`src/app/`、`src/components/`。页面不是静态原型。 |
| 后端 | 与 Web 同一个 Next.js Node 进程；Server Actions 负责校验、权限、事务、审计、刷新；少量 Route Handlers | `src/app/(app)/**/actions.ts`、`src/app/api/ask/route.ts`、`src/app/api/docs/[slug]/export/route.ts`。没有独立 BFF/任务服务。 |
| 身份与 Workspace | 签名会话 Cookie、活动用户查询、全局角色；Workspace 选择 Cookie 校验成员资格，`projects` 为 Workspace，`workspace_members` 为成员关系 | `src/middleware.ts`、`src/lib/auth.ts`、`src/lib/workspace.ts`、`src/lib/rbac.ts`。成员角色与全局写权限尚非完整的 Workspace 级权限矩阵。 |
| 领域逻辑 | 需求/任务/变更/测试/回归及规则分析；本地 SQL/文本检索 | `src/lib/impact.ts`、`src/lib/regression.ts`、`src/lib/retrieval.ts`。当前影响分析主要依据已登记关系，不读取 Git 差异。 |
| LLM / Agent | 可选兼容 Chat Completions 的远端模型调用用于问答组织、估算；失败可回退到本地逻辑 | `src/lib/llm.ts`、`src/lib/retrieval.ts`、`src/app/(app)/changes/actions.ts`。没有持久化 Agent Run/步骤、工具调度、检查点或自主执行循环。 |
| 数据库 | `better-sqlite3` 同步 API；默认 `data/app.db`，可用 `DB_PATH` 覆盖；WAL、外键、5 秒 busy timeout | `src/lib/db/client.ts`。本机检查到实际 `data/app.db` 和 SHOP 示例数据；这不是 mock-only UI。 |

当前部署形态是可在本机启动的单个 Next.js 服务。仓库未发现 Docker、Compose、Kubernetes、Terraform 或私有服务器部署清单；因此不能称团队共享部署已实现。`next.config.ts` 配置 Server Actions 请求体上限 4 MB，但当前资料上传处理并不存在。

### 2.2 SQLite 范围和耦合

`src/lib/db/schema.ts` 定义约 20 张表，覆盖用户、`projects`/Workspace、成员、里程碑、需求、任务、代码模块、需求/测试/代码关联、变更及影响、工时估算、测试建议、回归计划/用例/执行、Markdown 文档和审计日志。主要业务实体通过 `project_id` 或关系链归属 Workspace；`users` 是全局身份。

`src/lib/db/client.ts` 在打开数据库时执行建表和少量兼容性迁移、必要时注入示例数据，并使用读查询作用域 CTE 和写入触发器保护 Workspace 边界。Server Actions、页面查询及领域逻辑广泛调用同步 `all/get/run/tx` 包装器，个别全局身份或键分配路径使用原生 `getDb().prepare`。这使 SQLite 不只是配置项：SQL 方言、同步调用模型、作用域机制、事务和迁移脚本均与之绑定。`CREATE TABLE IF NOT EXISTS` 加个别补丁也尚未构成完整、可回滚的版本化迁移体系；`PRAGMA user_version=1` 只标识当前状态。

数据库中的 `requirements.source` 只是文本字段，不是可管理的 Source；`documents` 保存 `content_md`、标题、分类、关联和整数 `version`。编辑时校验并递增该整数，但覆盖原正文，没有不可变历史版本。`audit_logs` 保存动作摘要，不保存足以恢复正文的快照。`test_runs` 记录回归用例执行，不是 Agent Run。

### 2.3 文件、内容、版本与备份现状

| 能力 | 当前事实 |
| --- | --- |
| 原始文件上传/保存 | `docs` Action 读取 FormData 文本字段，没有处理 `File`；未发现原始文件库、对象存储客户端或认证下载路由。 |
| 解析与 Chunk | 没有导入流水线、解析器、页码/行号锚点或 Chunk 表。 |
| 内容持久化 | 手工编辑的 Markdown 正文存在 SQLite `documents.content_md`；结构化业务记录亦持久化于 SQLite。 |
| 版本 | 需求和文档的 `version` 是乐观并发控制数字，不是内容历史；没有 SourceVersion 或原文版本库。 |
| 搜索与引用 | `src/lib/retrieval.ts` 对现有表做 LIKE/中文词片段检索并引用应用记录；没有原始资料坐标、向量检索或知识图谱持久化。 |
| 备份/恢复 | 仓库没有可运行的正式备份、恢复与演练流程。`scripts/seed.ts --reset` 是重建示例库，不能当备份。 |

## 3. 目标运行环境

**已确认的首期环境决定（2026-11-30）：** 首期只在开发者本机运行；未来导入资料的原始字节应保存在 `~/ctf/traceflowStorge`（本机对应 `/Users/deloitte/ctf/traceflowStorge`，按用户提供的拼写），把该目录作为模拟的服务端存储根目录。当前目录尚不存在，上传/写入功能也未实现。现有 SQLite `data/app.db` 仍保存业务记录；原件存储与 DB 是两个需要一起备份的数据部分。团队共用私有服务器是后续场景，不是首期交付前提。

**建议：开发和团队环境区分配置与数据边界，首期不必因“多人使用”立即换数据库。** 需要调整的是部署、数据持久化、访问与运维合同；当前代码具备多 Workspace 业务概念，但不等于已具备团队生产运行能力。

| 维度 | 本机开发 | 团队共用私有服务器（第一阶段建议） |
| --- | --- | --- |
| 访问 | 开发者本机浏览器 → 本机 Next.js | 团队浏览器经内网/VPN、TLS 与反向代理 → 单个 Next.js 实例；用户不直接访问 DB/文件目录。 |
| 数据 | 当前 SQLite 在 `data/app.db`；拟定原件存储根目录为 `~/ctf/traceflowStorge`，尚未实现写入；可用示例数据 | 后续才定义生产 DB 与受保护文件存储；示例种子不可自动混入真实团队数据。 |
| 身份 | 本地测试账号/密钥 | 团队账号、Workspace 成员管理和权限、会话密钥管理；对敏感原文的下载和 Agent 工具访问同样鉴权。 |
| 运行 | `pnpm dev` 仅开发 | 固定版本构建、常驻进程、健康检查、日志、备份和恢复演练；读写进程与持久卷同机。具体交付方式待定。 |
| 隔离 | 不同开发者的 DB/Blob 不自动同步 | 服务端统一持有数据；所有元数据、文件、Chunk、检索和 Agent 操作强制 Workspace 范围。 |

私有服务器若需要多实例、独立后台 Worker 或跨机器共享读写，不能把同一 SQLite 文件放在 NFS 等网络文件系统上供实例直接访问；应在确定拓扑后再评估 PostgreSQL。SQLite 官方说明应用服务器与数据库同机、写入并发不高时仍可使用，但单库同时只有一个写入者，网络文件系统锁具有风险（[SQLite appropriate uses](https://www.sqlite.org/whentouse.html)）。

**待确认：** 预期并发用户/导入任务/Agent 写入量、是否必须多实例高可用、可用内网存储服务、敏感数据出网政策、RPO/RTO、容量和保留期限。没有这些信息，不能把“团队共用”直接推导为“必须 PostgreSQL”。

## 4. 存储分层与方案选择

### 4.1 首期推荐：保留 SQLite + 私有文件存储

| 数据 | 推荐承载 | 理由与边界 |
| --- | --- | --- |
| Workspace、Source、版本、任务状态、关系、审计 | 现有 SQLite，新增受 Workspace 约束的表 | 延续当前事务、授权与查询体系；不要把原始资料塞进既有 `documents`。 |
| 原始文件、代码库快照中的原始字节 | 首期拟保存在本机 `~/ctf/traceflowStorge`；未来部署时再确定受保护的文件/Blob 存储 | 保存不可变字节及校验和；禁止放在 `public/` 或只存客户端路径。应用通过受控接口下载。Git 获取方式尚未确认为本次导入范围。 |
| 解析正文、结构、Chunk、定位锚点 | SQLite 表；大型中间产物可单独 Blob，DB 保存引用 | 小中规模、事务关系与引用检索便于维护；设定容量上限并监测增长。解析结果是可重建派生数据，须关联精确原文版本。 |
| Embedding | 首期可不生成；需要语义检索时存模型版本、维度、Chunk ID、向量及可重建索引 | 先验证文本检索质量和数据规模。可在同一 DB 保存小规模向量数据，但没有现成高效近邻检索能力；规模/延迟达阈值再选扩展或服务。 |
| Knowledge Graph | 先用节点、边、断言及证据关联等关系表 | 图谱需要的是可验证关系与版本/证据，不必先上专用图数据库。复杂图遍历成为瓶颈后再选专用引擎。 |
| Agent State | DB 中的 Task/Run/Step/Event、状态变更、检查点与幂等键；大工件放 Blob | 当前不存在 Agent 状态；后续必须能重启恢复、追溯每次读取的 SourceVersion 和输出证据。 |

**物理库与逻辑层可分开看：** 在规模适中时，元数据、解析内容、图谱关系、Agent 状态可以共用一套 SQLite 或 PostgreSQL 关系库，通过表和外键隔离；这不意味着把所有数据塞进单表。大二进制原文与可再生的大型索引应独立为 Blob/派生存储。SQLite 可技术上保存 BLOB，但对原始文件的备份体积、导出、下载权限和生命周期管理不利，此处建议拆开。

### 4.2 替代方案与迁移代价

| 方案 | 适用前提 | 收益 | 主要成本/风险 | 当前结论 |
| --- | --- | --- | --- | --- |
| SQLite + 本地私有文件目录 | 单机服务、低至中写入并发、可接受单机故障恢复 | 最贴近现有代码、最小技术引入 | 同时写入串行；须自行做 DB+文件一致备份，部署不可随意多副本 | **推荐作为首个资料导入切片**。 |
| PostgreSQL + 私有文件/对象存储 | 多应用实例、持续并发写、独立 Worker/数据库服务、托管备份/HA 要求 | 独立 DB 服务、更高写入并发、团队运维便利 | 迁移约 20 表及数据、原始 SQL/触发器/作用域、同步 `better-sqlite3` API、事务、种子、脚本和全部关键路径验证；需 DBA/托管运维 | **条件触发后迁移**，不是资料导入前置条件。 |
| SQLite + 内网对象存储 | 已有合规 S3 兼容服务、文件量/备份要求高，但 DB 仍单机 | 文件可独立扩容和生命周期管理 | 对象与 DB 不能单事务提交；需要暂存、校验、补偿清理、权限和备份协调 | 可作为文件层替换，不要求同步更换 DB。 |
| PostgreSQL + 向量/图服务等完整拆分 | 已有规模、性能指标或组织服务标准 | 专门能力 | 最多服务、同步/一致性和成本；当前缺少验证依据 | 暂缓。 |

PostgreSQL 迁移应估计为**中高成本的跨层工程**，不能仅替换驱动。先将访问/文件合同稳定，建立可重放的数据迁移与对账，随后分批迁移并做 Workspace 越权、并发写、原文引用、备份恢复测试。PostgreSQL 官方提供多种备份方法，但具体 RPO/RTO 仍取决于部署与演练（[PostgreSQL backup documentation](https://www.postgresql.org/docs/current/backup.html)）。

**可用托管服务：** 如果组织已有批准的内网 PostgreSQL、S3 兼容对象存储和密钥/备份服务，可优先复用；是否可用公网 SaaS、外部 Embedding/LLM、托管向量服务取决于资料分类与数据出境政策。当前代码会在配置模型密钥时向外部 Chat Completions 端点发送上下文，导入敏感资料前必须明确脱敏/禁用策略。不要仅因“托管方便”就把原文发到外部服务。

## 5. 资料导入的数据与处理合同（建议，尚未实现）

### 5.1 最小领域模型

| 实体 | 身份与关键字段 | 职责 |
| --- | --- | --- |
| `Source` | `id, workspace_id, type, origin, scope/config, status, created_by` | 一个可持续更新的逻辑来源；例如一份上传资料或一个受限 Git 路径。来源配置中的凭据应单独安全存放。 |
| `SourceVersion` | `id, source_id, external_revision?, manifest_hash, acquired_at, status` | 某次取得的不可变原始内容集合；Git commit、远端修订号或上传序号均是外部版本信息。上传单文件也可视为只有一项的集合。 |
| `SourceDocument` | `id, source_version_id, path, title, media_type, original_locator, blob_key, sha256, size` | 版本中的原始文件单元；一份上传文件可是一单元，一个 Git 快照可包含多个路径。与现有可编辑 `documents` 表区分。 |
| `ProcessingRun` | `id, source_version_id, parser_version, state, error, coverage, started_at, ended_at` | 对同一原文版本进行解析的某次执行；解析器升级或失败重试不改写原文版本。 |
| `Chunk` | `id, processing_run_id, source_document_id, sequence, text, content_hash, heading_path, page/line/offset/table_anchor` | 可搜索、可引用的解析片段，永久指向某个不可变版本与定位坐标。 |
| `Evidence` | `id, workspace_id, source_version_id, chunk_id?, anchor, quoted_span/hash, captured_at` | 被知识断言、需求、Agent 输出或人工结论引用的证据边；可回到原文及具体位置。 |
| `ImportAttempt` | `id, source_id, idempotency_key, requested_revision?, state, retry_count, started_at, ended_at, error, coverage` | 每次导入/重试的执行与可见结果，不与 SourceVersion 混淆。 |

推荐外键链：`Workspace(projects) → Source → SourceVersion → SourceDocument`，解析结果通过 `ProcessingRun → Chunk` 连接原文，`Evidence → 使用它的业务实体/Agent 输出` 指回版本、Chunk 和原始定位。各层都应验证 Workspace 一致性；仅靠请求传入 ID 不足以隔离。Source 的“当前可用版本”及其已发布解析执行应是显式指针；失败的新版本不得覆盖旧版本。Evidence 保留版本 ID 和原始定位，即使后续重新解析/重新导入，历史引用仍可解释。

**区别于现有模型：** 原 `documents` 可继续作为人工编写的知识文档；未来若要引用导入内容，应通过关联指向 SourceDocument/SourceVersion，而不是把导入结果覆盖为 `content_md` 并丢失原文。现有 `requirements.source` 文本也不能替代 Evidence 外键。

### 5.2 导入状态与一致性

1. 创建 `ImportAttempt`，验证用户对 Workspace/Source 的权限、来源范围、文件类型/体积和幂等键；展示预期范围。不得仅依赖 UI 过滤。
2. 将原文流写入非公开暂存区，计算 SHA-256、大小、媒体类型并检查配额；成功后以不可变键发布 Blob。不要将客户端文件路径当作持久存储。
3. 在短事务中记录 SourceVersion/SourceDocument 的 Blob 引用和导入状态；解析在事务外运行，避免长时间持有 SQLite 写锁。导入任务的状态与错误持久化，支持进程重启后的重试。
4. 在 ProcessingRun 中解析成 Chunk，保存页、章节、行、字节/字符偏移等适合该格式的锚点；验证 Chunk 可反查原文。无法解析的部分须记录跳过原因及覆盖率。
5. 成功时在事务中发布可检索版本并切换当前版本指针；失败时保留上个可用版本和失败记录。Agent/检索只读已发布且获授权的版本。

**重复导入：** 用 Workspace + Source 身份 + 外部 revision/清单哈希识别重复；相同字节可记录一次 no-op Attempt，不必重新解析。解析器版本变化时，即使原文相同也允许新建 ProcessingRun 和派生 Chunk，但不可改写原始 SourceVersion。跨 Workspace 不做可见性或引用共享；如做底层 Blob 去重，也不得泄露另一个 Workspace 的存在。

**失败重试：** 按阶段持久化状态、重试次数和错误；阶段操作以版本/幂等键可重放；发布前清理或回收孤儿暂存 Blob。失败不能让半解析数据进入检索，也不能把旧引用改指新版本。并发导入同一 Source 要有唯一约束或串行发布规则。

**备份恢复：** DB 与原始 Blob 必须作为一个可恢复集合，备份记录一致性时间点、Blob 清单/哈希、应用/schema/parser 版本；备份期间保留 DB 快照引用的不可变 Blob，待文件清单核验后才允许回收。恢复后校验外键、Blob 存在性/哈希并抽查引用链。SQLite 在 WAL 模式下不可只在线复制 `app.db`；使用 SQLite Online Backup API/受控快照，且把 Blob 纳入同一恢复计划（[SQLite Backup API](https://www.sqlite.org/backup.html)、[WAL](https://www.sqlite.org/wal.html)）。RPO/RTO、保留期和异地副本由业务/运维确认。

### 5.3 Agent 可追溯性

一次 Agent Run 应记录：操作者/触发任务/Workspace、模型与配置版本、工具调用及其输入输出摘要、读取的 SourceVersion/Chunk ID、生成的 Evidence、状态转换和最终工件版本。引用至少能解析为“来源名称 → 不可变版本 → 文档路径/标题 → 页/章节/行或稳定偏移 → 原文片段”。展示引用时再次检查当前用户对 Workspace 与原文的访问权；原文删除/到期时保留明确的失效状态，不能悄悄改链到最新版。Agent 运行状态、检索索引和原文版本应分别管理；索引可以重建，来源与审计证据不能随意重建或覆盖。

## 6. 建议的推进顺序与决策点

1. **首期按已确认的本机环境推进：** 沿用 SQLite，原件存储根目录为 `~/ctf/traceflowStorge`；明确本机 DB + 原件的备份与恢复。团队私服拓扑、内网对象存储和外部 LLM/Embedding 数据政策留作后续决策。
2. **定最小资料类型与规模：** 首批上传格式、单文件/单 Workspace 上限、Git 是否首批、可引用的最小粒度。基于此确定 Blob 与解析锚点合同。
3. **先实施可追溯原文链：** Source、SourceVersion、SourceDocument、Chunk、ImportAttempt、权限、版本发布、下载/引用、恢复演练。首期无需 Embedding、专用图数据库或独立 Agent 平台。
4. **再扩展检索、知识与 Agent：** 先用已有文本检索与关系库，实测准确率、响应时间和写入量；达到明确阈值后再选择向量索引、PostgreSQL 或专用服务。

### 待业务/运维确认清单

| 议题 | 为什么决定方案 |
| --- | --- |
| 团队部署是否必须多实例、多少同时导入/运行的 Agent | 决定 SQLite 单写者是否足够，以及是否需要独立队列/DB。 |
| 首期是单文件、代码库快照或两者；目录/压缩包/远程 Git 的选择；格式/大小/数量 | 决定导入 UI、解析器、文件容量和 Source 身份规则。Git 等连接方式尚未确认纳入。 |
| 原文保留、更新、撤回、删除以及历史引用是否继续可见 | 决定版本生命周期与 Evidence 的合规边界。 |
| 文档中的表格、图片、PDF 页码、代码行号需要何种引用精度 | 决定解析结构与锚点字段；不能统一假设字符偏移足够。 |
| 资料密级、Workspace 之间是否共享、外部 LLM/Embedding 可否接收原文 | 决定服务边界、去重范围和脱敏策略。 |
| RPO、RTO、备份保留、容量预算和是否有现成内网托管服务 | 决定 SQLite+文件方案是否符合正式环境要求。 |
| Agent 是否需要长任务、并行工具调用、人工审批/恢复 | 决定 Agent State/Worker 设计；不能从现有 `test_runs` 推断。 |

## 7. 结论

**当前事实：** TraceFlow 是有真实 SQLite 持久化和 Workspace 隔离的 Next.js PoC；尚无原始资料导入、不可变资料版本、文件库、Embedding、知识图谱存储或可恢复 Agent 执行。

**推荐基线：** 在首个资料导入切片和单机私有服务器阶段保留现有 Next.js + SQLite，增加受控原始文件存储与独立的 Source/Version/Document/Chunk/Evidence 合同；把备份、隔离、版本发布和引用回溯作为基础能力。PostgreSQL 是部署拓扑与并发指标触发的后续选择，不是先决条件。

**仍待确认：** 完整需求原件现不可读取；具体导入范围、合规边界、容量、可用托管服务和运维目标尚未定稿。实施前应更新此文档的相应决策，不把建议误写为现有能力。
