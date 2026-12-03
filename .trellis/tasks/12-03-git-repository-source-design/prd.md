# 在现有“本地文件夹”导入中识别 Git 仓库

## Goal

沿用截图中的“资料与知识”→“导入资料”→“本地文件夹”。选中目录后自动识别 Git，并在资料卡片右侧显示当前分支。Agent 按需从原目录读取代码用于 BA 需求变更影响分析；不迁移、复制或批量索引整库。

## Confirmed user requirements

- 不新增“添加本机 Git 仓库”选项；保留现有“本地文件夹”入口。
- 在该入口选择目录时自动识别 Git，普通目录仍作为普通文件夹资料。
- 项目文件保持在当前本机源目录；当前都是本地开发，不做目录迁移。
- 资料卡片右侧显示该项目当前分支，Agent 可读代码用于影响分析。
- 设计已获确认，用户随后授权实施产品代码。
- 用户已确认：保留现有“本地文件夹”选项，在该选项内部调整目录选择方式，以取得服务端可访问的本机路径并自动识别 Git。
- 后续用户明确要求点击后打开系统文件夹选择窗口，不以手动路径输入作为主流程；已确认此修正。

## Current facts

- 现有“本地文件夹”用 `<input type="file" webkitdirectory>`，只能获得文件和相对路径，不能提供原目录绝对路径；当前会上传字节并保存副本。
- 控件默认排除 `.git`。后端不能从现有上传数据可靠判定 Git 身份或原位读取路径。
- 已上传资料有 SourceVersion/SourceFile/SourceChunk；普通 `/ask` 只读已保存的文本块。
- 既有 BA 设计要求把影响分析加入同一 BA 角色，不新增独立 Agent。

## Recommended contract

- 同一个“本地文件夹”选项内部改用服务端可识别真实路径的受控本机目录选择，允许在该表单粘贴路径。服务端自动检测 Git；不新增顶层选项。
- Git 目录只登记 Workspace 下的活资料来源和路径引用，按需原位读取。普通目录继续原有资料语义，旧上传记录保持可用。
- 当前分支带检测时间，目录不可访问时标为失效；Agent 引用带文件哈希和读取时间，内容变化后提示失效。
- Agent 逐次检查用户、Workspace、路径和读取配额；代码出网需单独许可。

## Implementation decisions

- 本机允许根目录由 `TRACEFLOW_LOCAL_SOURCE_ROOTS` 配置；未配置时使用应用目录的父目录。登记需 `doc.write`，读取需当前 Workspace 和 `ai.ask`。
- 默认不把仓库代码送到模型端点；仅 `TRACEFLOW_ALLOW_REPOSITORY_MODEL_CONTEXT=1` 时允许。

## Acceptance criteria

- [x] 资料导入页面保持“单文件”“本地文件夹”两个选项。
- [x] 选择 Git 根目录后服务端自动标 Git，右侧显示真实当前分支；普通目录保持普通资料显示。
- [x] Git 项目文件没有被迁移、复制或整库批量索引。
- [x] BA 在授权 Workspace 内按需读取原目录，输出路径、行号、哈希和读取时间。
- [x] 源文件变更或消失后旧引用不冒充当前内容。
- [x] 跨 Workspace、无权限及路径越界不能读取。

## Design deliverable

修订后的完整方案见 [`info.md`](info.md)。原 Arena 候选采用整库复制前提，已由用户修正，原评分不用于当前方案。

## Implementation verification

- 同一“本地文件夹”入口改为 macOS 系统文件夹选择窗口，选择后自动检测 Git；页面移除手动路径输入框。
- `pnpm typecheck` 先生成 Next route types，解决 `.next/types` 生成文件缺失时的 TS6053。
- `osacompile` 编译文件夹选择脚本通过；实际系统弹窗交互尚未做自动化验证。
- `pnpm lint` 通过，0 错误、10 条现有警告；`pnpm typecheck`、本地仓库验证、原有资料导入验证、开发样式 HTTP 检查和 `git diff --check` 通过。

## Out of scope

- 不提交或推送。
- 不自动 clone、fetch、checkout 或执行项目代码。
