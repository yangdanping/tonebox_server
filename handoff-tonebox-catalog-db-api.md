# ToneBox Catalog DB/API 质量加固交接

日期：2026-07-17

项目根目录：

- 前端：~/Desktop/personal_project/tonebox
- 后端：~/Desktop/personal_project/tonebox_server
- Hono 学习 demo：~/Desktop/personal_project/learn/learn_hono

## 交接结论

当前检查点已经完成：

- PostgreSQL 基础 schema 和 seed 数据。
- 只读 catalog API。
- catalog API 质量审查中发现的安全、契约、类型、索引和测试问题。
- learn_hono demo 到 ToneBox 工程结构的学习桥接文档。
- 前端 catalog 已接入当前根路径 API，并统一使用字符串 BIGINT ID。
- 本地 CORS 支持以逗号分隔的精确 origin allowlist，已覆盖 Vite 5173/5174 端口回退。

这不表示完整 MVP 已完成。auth、session、cart、checkout、order 创建、物流写入和 admin 写操作仍未开始。

下一阶段由用户决定，本交接不预设继续前端还是继续后端。

## 本轮优化交付清单

- [x] 新增统一响应构造器 ApiResponse.success / ApiResponse.error。
- [x] 保留显式 HTTP status，不恢复旧 Koa 中 code = 0/-1 的双状态语义。
- [x] 普通 404、未知 500 和 HTTPException 使用相同 JSON error envelope。
- [x] /health 和 OPTIONS 等基础设施或协议响应不强制套业务 envelope。
- [x] pedals query 和 path param 改用 @hono/zod-validator。
- [x] availableOnly 只接受 true / false。
- [x] type 和 toneTag 最长 60 个字符，q 最长 120 个字符。
- [x] pedal ID 按 PostgreSQL BIGINT 边界校验。
- [x] API 和 repository 的 BIGINT ID 改用字符串，避免 JavaScript number 精度丢失。
- [x] stock_count 转 number 时增加 safe integer 防护。
- [x] feature routes 和顶层 app 使用链式返回，AppType 不再是 BlankSchema。
- [x] 导出 AppType，可供 Hono hc 客户端使用。
- [x] seed 密码从本地 SEED_USER_PASSWORD 读取，不再硬编码在源码。
- [x] production 环境禁止运行 demo seed。
- [x] 重复 seed 不再覆盖已有用户密码哈希。
- [x] 新增并应用 002 migration，删除无效 pedals_catalog_search_idx。
- [x] 新增只读 PostgreSQL repository integration suite。
- [x] 新增 learn_hono 到 ToneBox 的渐进式学习文档。
- [x] CORS 支持逗号分隔的多个前端 origin，并覆盖 Private Network Access preflight。
- [x] 已由真实 `http://localhost:5174` 页面验证目录加载与详情请求。

## 为什么仍然使用统一响应封装

行业常见名称是统一响应体、API response envelope、response wrapper 或 ApiResponse<T>。

本项目没有放弃这个模式。当前业务 JSON 约定：

成功：

~~~json
{
  "data": {}
}
~~~

失败：

~~~json
{
  "error": {
    "code": "PEDAL_NOT_FOUND",
    "message": "Pedal not found",
    "details": {}
  }
}
~~~

HTTP status 仍由 c.json 的第二个参数显式决定。ApiResponse 只构造 body，不隐藏 200、400、404、500 等协议状态。

没有使用 static class 的原因是当前 helper 无实例状态、继承或多态需求。ApiResponse 对象保留熟悉的 ApiResponse.success(...) 起手式，同时本质仍是两个易测试的纯函数。

详细说明见：

- docs/hono-demo-to-tonebox.md

## 当前 API

- GET /health
- GET /pedals
- GET /pedals/:id
- GET /tone-tags
- GET /pedal-types

GET /pedals 查询参数：

- type
- toneTag
- q
- availableOnly

重要契约变化：

- pedal、pedal type、tone tag 的 id 现在是 JSON string。
- 非数字、0、负数或超过 9223372036854775807 的 pedal id 返回 400 INVALID_PARAM。
- 不存在但格式合法的 pedal id 返回 404 PEDAL_NOT_FOUND。

当前 route 继续挂在根路径，不使用 /api 前缀。前端接入时应以本交接列出的路径为准。

## Hono 结构

关键文件：

- src/app.ts：应用组装、middleware、health、route mount、404、onError。
- src/server.ts：加载运行环境并启动 Node server。
- src/http/api-response.ts：统一业务 JSON body。
- src/middleware/error.ts：全局错误归一化。
- src/features/pedals/pedals.schemas.ts：query 和 param Zod schemas。
- src/features/pedals/pedals.routes.ts：Hono feature routes。
- src/features/pedals/pedals.repo.ts：参数化 PostgreSQL 查询和字段映射。
- src/features/pedals/pedals.types.ts：API domain types。

当前 catalog 数据流：

    server.ts
      -> app.ts middleware
      -> pedals.routes.ts validation/handler
      -> pedals.repo.ts
      -> PostgreSQL
      -> ApiResponse
      -> c.json

route -> repository 是当前有意保留的最短结构。catalog 没有复杂业务规则，不增加空 service 层。进入 order transaction 后才需要 service。

## 数据库实态

数据库名称是 tonebox，不是 coderx。

已连接并验证：

- PostgreSQL 18.3
- users = 2
- pedal_types = 5
- tone_tags = 8
- pedals = 7
- schema_migrations = 2

已应用 migrations：

- 001_initial.sql
- 002_drop_unused_catalog_search_index.sql

pedals 当前索引：

- pedals_pkey
- pedals_slug_key
- pedals_type_id_idx
- pedals_active_catalog_idx

已删除 pedals_catalog_search_idx。原索引表达式与实际查询不一致，且普通 B-tree 无法优化前置通配符搜索。

当前 7 条数据无需 pg_trgm。只有 catalog 数据规模和搜索延迟实际增长后，才评估 GIN + pg_trgm。

## Seed 安全策略

真实 env 文件继续使用：

- .env.development
- .env.production

二者均被 Git 忽略，不提交。

本地 .env.development 已生成 SEED_USER_PASSWORD，不在交接中记录具体值。

规则：

- 只有 NODE_ENV=development 时允许运行 db:seed；test、staging、preview、production 和未设置环境都会直接失败。
- development 首次创建 demo 用户时要求 SEED_USER_PASSWORD 至少 12 个字符。
- 已存在 ydp / neo 时，只同步 role 和 profile display_name，不更新 password_hash。
- 本轮已真实执行重复 seed，并验证两个用户执行前后 password_hash 未变化。

## 测试入口

快速单元/路由测试：

    pnpm --pm-on-fail=ignore test

真实 PostgreSQL repository 集成测试：

    pnpm --pm-on-fail=ignore test:integration

TypeScript：

    pnpm --pm-on-fail=ignore build

2026-07-17 重新验证结果：

- 快速 suite：34 passed，4 integration tests skipped。
- PostgreSQL integration suite：4 passed。
- TypeScript `tsc --noEmit`：通过。
- 运行态 CORS：5173 与 5174 返回各自精确的 allow-origin，未配置的来源不返回 allow-origin。
- 数据库只读核对：users=2、pedal types=5、tone tags=8、pedals=7、migrations=2。
- migration 002 已应用，`pedals_catalog_search_idx` 不存在；保留 4 个有效 pedals 索引。
- Hono declaration emit：包含 /health、/pedals、/pedals/:id、/tone-tags、/pedal-types，不再是 BlankSchema。
- migration runner：002 已应用。
- 重复 seed：用户密码哈希未变化。

## 学习文档

新增：

- docs/hono-demo-to-tonebox.md

内容覆盖：

- demo author router 与 ToneBox pedals router 对照。
- createPedalsRoutes({ repository }) 为什么看起来多一层。
- Koa ctx 与 Hono Context 对照。
- app.ts / server.ts 拆分。
- Zod query/param validation。
- repository dependency injection。
- ApiResponse 统一响应。
- app.request 测试。
- Hono RPC AppType。
- 推荐阅读顺序和暂时可以不学的内容。

docs 与 handoff 已从 .gitignore 排除规则中移出，会正常出现在 git status 中并随分支交付。

## 当前 Git 状态

- 当前分支：`codex/tonebox-quality-hardening`。
- 2026-07-11 的质量加固长期处于未提交状态；2026-07-17 正在把它与 CORS 修复整理成可审查提交。
- 本轮没有回退或覆盖既有改动，而是在其基础上完成验证和收口。

## 明确未完成的下一阶段

以下事项没有在本轮实现：

- HttpOnly Cookie auth、session middleware、CSRF 方案。
- auth/order 写接口所需的 credentials CORS 和 POST/PATCH allowMethods。
- order transaction、价格重算、row lock 和库存并发控制。
- rental_days 与订单金额的进一步数据库一致性约束。
- logistics sequence 唯一约束。
- catalog pagination；当前仅 7 条数据，暂不增加协议复杂度。
- admin 写操作。

在开始下一阶段前，优先阅读：

1. docs/hono-demo-to-tonebox.md
2. src/features/pedals/pedals.routes.ts
3. src/features/pedals/pedals.repo.ts
4. src/features/pedals/pedals.routes.test.ts

## 旧设计资料

- MVP 设计 spec：~/Documents/Codex/2026-05-22/users-yangdanping-documents-codex-2026-05/docs/superpowers/specs/2026-05-23-tonebox-mvp-design.md
- MVP 实施计划：~/Documents/Codex/2026-05-22/users-yangdanping-documents-codex-2026-05/docs/superpowers/plans/2026-05-23-tonebox-mvp.md

旧资料中的 /api 前缀、任务顺序和状态是早期设计，不应覆盖本交接记录的当前实态。
