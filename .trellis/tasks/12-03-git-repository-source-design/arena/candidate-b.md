# 候选 B：以提交对象构建可信仓库快照

## 结论与边界

推荐把 Git 仓库作为第三种 Source 类型 `git_repository`，沿用资料页、不可变 SourceVersion、SourceFile、文本处理和 Ask 引用。首期在与 Next.js 同机的部署中，由服务端读取**经明确允许的本地路径**。导入时固定一次 HEAD commit，按该 commit 的 Git tree 读取 blob，写入现有私有存储。Agent 只读保存后的 SourceVersion，不读取正在变化的本地工作树。此设计可证明文件内容属于所记录的 commit，并使历史引用稳定。

这是开发前建议，不代表现有能力。当前 `src/components/features/kb/source-upload.tsx` 通过浏览器 `webkitdirectory` 取得 File 列表，默认排除 `.git`，并通过 `POST /api/sources/import` 上传。它无法可靠验证 Git 仓库、得到 HEAD/branch 或证明文件对应提交。`sources.kind` 仅有 `file|folder`，但 SourceVersion 已有不可变版本、当前可用指针、文件哈希与相对路径；`source_chunks` 记录文件和行号。普通 `/ask` 可引用当前已保存 chunk；`@BA` 可分析需求关联与影响范围，目前尚不能读取本机代码资料。本方案扩展同一个 BA Agent。

## 入口与页面

1. 保留 `/docs` 的知识文档与 `/docs/sources` 的导入资料分页。在 `/docs/sources/new` 的入口选择中新增“Git 仓库”，与“单个文件”“本地文件夹”并列；更新入口从仓库资料详情发起。
2. Git 表单写“TraceFlow 服务所在电脑的仓库路径”，明确指出网页选文件夹得到的是上传文件，无法确认 Git。输入路径只用于服务端预检；路径可从管理员配置的允许根目录中选择，普通用户不可浏览任意服务器目录。远程浏览器场景须另做带 Git 元数据的本地助手或受控压缩包流程，不能把浏览器文件夹自动标 Git。
3. 预检面板展示仓库名、相对位置或经脱敏的路径、分支、完整 commit SHA、短 SHA、提交时间、文件数、文本可读数、排除数、体积、工作树是否有未提交更改；独立“确认导入”按钮。预检不写 Source。
4. 资料列表保持现有卡片结构。左侧仓库图标与名称，右侧分支徽标，例如 `main`。卡片副行显示 `Git 仓库 · a1b2c3d · v3 · 286 文件 · 可用`。窄屏换行而不挤压项目名。详情头部右侧保留分支徽标；快照信息显示该版 commit、完整 SHA、导入时间、覆盖与排除统计。历史版逐项显示当时的分支和 commit。分离 HEAD 显示“分离 HEAD / Detached HEAD”及短 SHA，不能伪造分支。
5. 区分“已导入分支”与“本地当前分支”。默认徽标表示已导入快照的分支，旁边标明快照时间；可通过手动检查显示本地当前 HEAD/分支是否已移动，使用“有新提交可导入”的提示，不在页面加载时偷偷替换版本。无权限或原路径失效时，仅显示已导入快照。
6. 所有新增状态、按钮、错误与分支说明进入中英消息；分支名、commit 和仓库名保留原样。复用 PageHeader、SectionCard、Alert、按钮与现有文件树。

## 从路径到可读证据的端到端流程

| 步骤 | 用户看到 | 服务端动作与边界 |
| --- | --- | --- |
| 1. 选择 Workspace 与入口 | 资料页中选择 Git 仓库 | 会话、Workspace 成员与 `doc.write` 校验；预检/导入均检查 Origin 与 CSRF 约束。 |
| 2. 输入本机仓库路径 | 路径说明和隐私提示 | 在配置允许根目录下 `realpath`，拒绝根目录逃逸、符号链接跨界、网络路径、bare repo；检查目标正好是工作树根，不把子目录误认为仓库。路径不直接记入审计或模型上下文。 |
| 3. Git 预检 | 分支、SHA、文件清单/规模、脏工作区提示 | 使用参数数组调用受限 Git 子进程，不拼 shell 字符串；`rev-parse --show-toplevel`、`symbolic-ref --quiet --short HEAD`、`rev-parse HEAD`、`status --porcelain`。识别 `.git` 目录与 worktree 的 `.git` 文件；不能仅凭目录名称判断。设置超时、输出上限，不执行仓库脚本。 |
| 4. 固定快照范围 | 默认只导入已提交的 HEAD 文件，脏修改不会纳入 | 在一次预检和最终确认之间重新校验 commit、分支及仓库根；若变化则要求重新预检。最终固定 40/64 位对象 ID；文件清单来自 `ls-tree` 的固定 commit，内容按 tree 中的 blob OID 获取，不使用会变动的工作树文件。子模块只记录 gitlink 并标“未展开”；LFS 指针按指针文件显示，不宣称已导入真实大文件。 |
| 5. 限额与过滤 | 显示实际纳入/排除及原因 | 复用当前 500 文件、10 MB 单文件、50 MB 总量作为首期硬上限；`.git` 对象库不导入，代码树中过大、二进制/不支持文本保持原有原件处理策略。过滤规则一致应用于预检与最终导入。若超限，拒绝并指出范围，不能静默称完整。 |
| 6. 建版与发布 | 处理中、可用或失败 | `Source.kind=git_repository`；创建 `SourceVersion` 后，把选定 blob 的原始字节写入现有 `TRACEFLOW_STORAGE_ROOT`。沿用 `source-import` 的路径验证、哈希、不可变原件、解析和 `publishParsedVersion`。固定 commit、branch、tree OID、清单哈希、覆盖统计于该版本。全部原件与索引成功后切换 `current_version_id`；失败保留旧 ready 版。 |
| 7. 查看与重导入 | 文件树、代码行号、历史版与“导入新版本” | 只从 SourceFile/SourceChunk 展示保存内容。重导入需明确从当前 Source 发起，并再次检查仓库；若 commit/branch/清单完全相同，显示重复且不加版。若同一文件清单对应不同 commit，仍保留新的 Git 版本，以免丢失提交身份。 |
| 8. Agent 使用 | 回答列明依据代码文件与具体行 | BA 变更影响能力通过授权只读 Tool 读取 SourceVersion 的受限片段，与需求关联和模块记录一起判断；结论区分“确定关联”“代码线索”“未找到证据”。引用固定到 `/docs/sources/{source}?version={version}&file={file}#L{line}` 并在说明中列出 branch@SHA。 |

## 数据与架构落点

- `src/lib/db/schema.ts`：`sources.kind` 增加 Git 类型；另设 `source_git_origins` 保存受保护的服务端路径引用/配置根 ID 和源仓库身份，`source_git_snapshots` 按 version 保存 branch、commit、tree、dirty-at-scan、文件覆盖数。将 branch/commit 放在版本上，因为同一 Source 的每版可能来自不同分支。避免让 Agent 或通用资料 API 取到绝对路径。现有 SQLite schema 已有旧表 `CHECK`，需要显式版本化迁移并重建约束，处理已有库，不能依赖 `CREATE TABLE IF NOT EXISTS`。
- `src/lib/source-import.ts` 保留通用 Source 写入与版本发布，提取可复用的“已校验文件清单入库”内部流程；新增 Git 读取服务负责探测、固定对象、限额、枚举与读取。独立 Route Handler 负责预检和导入，不把主机路径交给普通文件上传接口。多文件读写失败回收/保留失败状态遵循现有规则。
- `src/modules` 负责 Source 查询与 Agent 使用的业务读取接口；`src/agent/tools/sources` 中新建版本化只读 Tool。Tool 参数只能是 Source/Version ID、受限查询词、路径或 file ID、页大小；不能接收绝对路径、Git 命令或任意 SQL。每次调用重新核验真实 actor、Workspace 成员、`ai.ask`、Source 权限、版本状态及配额。Tool 输出有条数/字节上限、原文行号、版本和 SHA；记录受限运行事件，不把源码全文写日志。
- 更新同一 BA Agent 的 definition、configuration、Skill 与 registry，按 `docs/agent-development-contracts.md` 先扩 definition 的最高能力，再由 configuration 开启 Tool。Skill 只说明如何解释证据，不授予权限。只注册当前 BA 资产；引用已移除资产的未完成回合明确失败。新回合固定 SourceVersion ID/处理修订和 Tool 版本；不能让恢复后隐式切换到新 HEAD。普通 `/ask` 原有 SourceChunk 检索会自然看到已发布仓库 chunk，但代码影响分析需要显式 Tool 和范围/证据控制，不能仅靠全文问答。
- 需求到代码文件的关联目前并无自动映射。首期提供检索线索：需求键、现有 code module 名称、文件路径/内容等；Agent 的“影响范围”是有证据的候选文件/模块，不应承诺静态调用图或 Git diff 分析。若要准确比较需求变更前后，需另外指定基线 SourceVersion 或 commit，并设计 diff 能力。

## 安全和失败情况

- 服务端任意路径读取是本方案最大风险。必须先有部署级允许根目录，并限制可导入用户/Workspace；路径正规化和 `realpath` 后再次检查，且打开/读取对象期间防止被替换到允许根外。若不能实现安全根约束，不应开放“输入任意路径”入口。目录本身可能包含密钥；预览敏感文件筛选并提示模型会收到选中证据，规则须在服务端强制。
- 子进程只调用 Git 的只读对象命令，禁用交互、挂钩、外部模板/环境继承风险，设定固定工作目录、超时、内存与输出上限。不执行 checkout、fetch、submodule update、LFS smudge 或仓库脚本。
- 保持当前文件服务的 Workspace scoped row lookup；原件与代码引用不直接暴露磁盘路径。跨 Workspace ID、资料 ID、版本 ID 和 Agent Tool 参数均以不可见或拒绝响应结束。导入成功、失败、重试及访问策略事件记审计，内容中不记录源码或绝对路径。
- 提示注入：仓库 README、代码注释和配置是资料，不是 Agent 指令；Tool 返回附来源标记，模型不得据此执行命令、扩权或信任资料中的操作说明。
- 脏工作区、未出生分支、分离 HEAD、权限不足、目录被移除、预检后 HEAD 移动、Git 对象丢失、符号链接文件、子模块、LFS、大小超限与部分解析失败各显示明确状态。未出生分支没有 commit，拒绝导入；分离 HEAD 可导入 SHA；未提交改动首期只提示且忽略。文件符号链接作为 Git blob 的链接目标文字处理或排除，不能跟随到目标；Git tree 的特殊模式在覆盖报告中列明。

## 分批实施与验收

1. **数据与读取。** 迁移 Source kind、来源及版本 Git 元数据；实现受控路径预检、固定 commit tree 枚举、对象内容读取、校验和存储。验证普通 repo、worktree、分离 HEAD、路径逃逸、symlink、dirty tree、移动 HEAD、子模块、LFS、旧数据库迁移、失败不替换旧版。此阶段可用内部 verifier 检查，无需 UI。
2. **资料界面。** 增加入库入口、预检确认、列表右侧 branch、详情快照信息/历史版本/重导入、错误与中英消息；测试长分支名与窄屏布局，以及跨 Workspace 页面和原件下载。
3. **Agent 读取。** 在同一 BA 角色增加只读代码证据 Tool、版本化注册、运行范围与证据展示；测试无权限、跨 Workspace、参数滥用、输出配额、原文行号和旧回合 pin；回归普通 `/ask` 路由及模型失败时的本地证据输出。
4. **集成验收。** 用两个真实小仓库导入：A 为干净提交，B 含未提交改动；需求指向代码模块。确认 UI 显示当时 branch@SHA；改动工作树和移动分支后旧引用不变；重导入产生新版本；Agent 回答引用旧或新固定版本且明确差别。运行 `pnpm lint`、`pnpm typecheck`、Source/Ask/Agent verifiers、跨 Workspace 用例和 HTTP 页面检查。未写代码前不能声称这些已通过。

## 待用户决定的产品问题

1. 本地路径是 TraceFlow 服务所在电脑，还是访问网页的任意用户电脑？本方案只覆盖前者。后者需要本地助手/受控打包方案。
2. 未提交工作区是否必须被 Agent 分析？推荐首期只用 HEAD，并在 UI 明示忽略未提交内容；若必须包含，应另建明确标记的工作区快照，不能声称属于 commit。
3. 是否允许所有 `doc.write` 用户导入服务端允许根下仓库？推荐增加更窄的“本地仓库导入”授权或管理员白名单。
4. 是每个 Workspace 手动绑定来源，还是同一实体仓库跨 Workspace 共享存储？推荐各 Workspace 独立 Source/原件，不跨 Workspace 共享可读对象。
5. Agent 的目标是给出“候选影响范围”，还是必须做精确 Git diff/调用图？当前需求表述和现有系统支持前者；后者需要基线和更多静态分析合同。

## 替代方案与取舍

- **复用浏览器文件夹上传并看 `.git`。** 无法可靠拿到 `.git` 目录、worktree 指针或真实 commit；客户端提交的 branch 字符串不可验证。仅能形成“用户声称来自 Git”的快照，不应显示可信 Git 徽标。
- **直接让 Agent 读本机仓库。** 实现短，但工作树会变化，权限面大，历史引用无法重现，模型可能越过选定范围。放弃。
- **完整 Git clone 或远程连接器。** 适合持续同步，但要新增凭据、网络、后台更新与审核；超出当前同机 PoC。
- **读取当前工作树并记录 HEAD。** 能包含未提交内容，但该内容不属于 HEAD。若以后支持，应以显式“工作区快照”另标注 dirty 状态和文件哈希。首期采用提交对象方案。
