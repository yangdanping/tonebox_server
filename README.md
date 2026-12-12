# ToneBox Server

ToneBox Server 是效果器租赁原型的 Hono + PostgreSQL 后端。它提供公开目录、数据库 session、customer 订单和 admin 履约接口，并把身份、金额、状态机、实际单件分配和库存并发规则保留在服务端边界。

跨前后端的当前状态、架构、决策和 Agent 案例位于同级前端仓库 [`tonebox/docs`](../tonebox/docs/project-status.md)，下一会话从唯一的 [`tonebox/HANDOFF.md`](../tonebox/HANDOFF.md) 继续。本文只维护后端独立启动和开发所需的信息。

## 技术栈

- Node.js、TypeScript、pnpm
- Hono、`@hono/node-server`
- Zod、`@hono/zod-validator`
- PostgreSQL、`pg`
- bcryptjs、HttpOnly cookie session
- Vitest

## 配置

开发环境从被 Git 忽略的 `.env.development` 加载，production 从 `.env.production` 加载。需要的变量按用途配置，不要提交实际值：

```dotenv
DATABASE_URL=postgresql://...
HOST=127.0.0.1
PORT=3001
CORS_ORIGIN=http://127.0.0.1:5173
NODE_ENV=development
SEED_USER_PASSWORD=至少十二个字符
```

`CORS_ORIGIN` 可以是逗号分隔的精确 origin allowlist。服务端会忽略通配符 `*`。会话、订单和运营接口使用 `Cache-Control: no-store`。

## 快速启动

```bash
pnpm install
pnpm db:migrate
pnpm dev
```

默认监听 `127.0.0.1:3001`。健康检查：

```bash
curl http://127.0.0.1:3001/health
```

首次需要开发账号和目录数据时运行：

```bash
pnpm db:seed
```

Seed 只允许 `NODE_ENV=development`，要求 `SEED_USER_PASSWORD` 至少 12 个字符。重复运行会同步种子用户的角色和 profile，但不会覆盖已有密码哈希。目录 seed 会用确定性 asset tag 幂等补齐单件；它不会重新激活维护/退役单件，也不会删除额外库存。

开发前端的角色入口调用 `POST /auth/dev-login`：`customer`/`admin` 分别使用既有 `neo`/`ydp`，且实际数据库角色必须一致。这个接口不验证或返回密码，也不创建账号；缺少种子账号时先运行 `pnpm db:seed`。非 development 环境对该路径返回 404。

## 数据库迁移

迁移位于 `src/db/migrations/`，通过 `schema_migrations` 记录已应用文件：

```text
001_initial.sql
002_drop_unused_catalog_search_index.sql
003_authentic_product_media.sql
004_unit_inventory_and_allocations.sql
005_remove_legacy_stock_count.sql
```

迁移是前向执行的。不要修改已经应用的 SQL 文件；需要变更 schema 时新增下一编号迁移。

004 先取得 `orders` 的 `EXCLUSIVE` 表锁，再检查 `confirmed`、`packing`、`shipped`、`delivered` 订单；存在活跃订单时会拒绝执行，因为旧数据无法安全推断实际单件。无活跃订单时，它按旧数量回填单件、安装短期 `stock_count` 兼容触发器，并永久要求活跃订单先有 allocation。这个不变量会阻止仍运行的旧后端在 004 后写出无分配确认单。

需要保留旧后端兼容窗口时，使用可执行的两阶段命令：

```bash
pnpm db:migrate --to 004_unit_inventory_and_allocations.sql
# 部署并验证新后端已接管；新代码在 004 schema 上可运行
pnpm db:migrate
```

第二条命令只应用剩余的 005，删除兼容触发器、函数和旧字段。004/005 是同一发布的分阶段切换，不是长期双写方案。全新环境或已经停止旧代码的环境可以直接运行不带 `--to` 的完整迁移。

## API

### 公开接口

| Method | Path           | 说明                                               |
| ------ | -------------- | -------------------------------------------------- |
| GET    | `/health`      | 服务健康状态                                       |
| GET    | `/pedals`      | 目录；支持 `type`、`toneTag`、`q`、`availableOnly` |
| GET    | `/pedals/:id`  | active 商品详情，允许库存为 0                      |
| GET    | `/pedals/:id/availability` | 查询指定租期内可分配的单件数 |
| GET    | `/pedal-types` | 效果器类型                                         |
| GET    | `/tone-tags`   | 音色标签                                           |
| POST   | `/auth/login`  | 用户名和密码登录                                   |

目录的 `q` 按字面匹配品牌、型号、描述、类型和音色标签，也支持“延迟”“过载”“合唱”等中文关键词。`%` 和 `_` 按普通字符处理。中文关键词维护在 `src/features/pedals/catalog-search.ts`。目录和详情已移除 `audioPreset`，现有数据库记录保留。仅限本地演示的参考图只在 development 返回，其他环境显示为待补图。

`GET /pedals/:id/availability?rentalStartDate=2027-01-12&rentalEndDate=2027-01-14` 返回查询当时的数量，如 `{"data":{"availableCount":1}}`。使用上海日期，起止日均计入。开始日在今天之前、结束日早于开始日或日期无效时返回 400。型号不存在或停用时返回 404。型号启用但无可分配单件时返回 0。查询与确认使用相同的冲突规则，只有确认时才实际分配。

### 开发接口

| Method | Path              | 说明                                                          |
| ------ | ----------------- | ------------------------------------------------------------- |
| POST   | `/auth/dev-login` | 仅 development；按 `customer`/`admin` 创建真实数据库 session |

### Session 接口

| Method | Path           | 说明                       |
| ------ | -------------- | -------------------------- |
| GET    | `/auth/me`     | 返回当前安全用户           |
| POST   | `/auth/logout` | 删除当前 session，保持幂等 |

### Customer 接口

| Method | Path          | 说明                                                  |
| ------ | ------------- | ----------------------------------------------------- |
| POST   | `/orders`     | 创建单型号、数量 1 的 `pending` 申请                  |
| GET    | `/orders`     | 当前租客的订单摘要 |
| GET    | `/orders/:id` | owner customer 的订单详情；admin 可查看并获得分配单件 |

### Admin 接口

| Method | Path                           | 说明                                                                                |
| ------ | ------------------------------ | ----------------------------------------------------------------------------------- |
| GET    | `/admin/orders?status=:status` | 按七种订单状态查看运营队列                                                          |
| GET    | `/admin/pedal-units`            | 按型号只读查看全部实际单件；包含 inactive 型号，不包含 customer/订单信息             |
| PATCH  | `/admin/orders/:id/status`     | 接受 `confirmed`、`cancelled`、`packing`、`shipped`、`delivered` 或 `returned` 目标 |

### 列表与分页

租客订单列表只返回订单号、状态、租期、天数、总额和型号信息。运营队列保留客户、收件和分配信息。两份列表都省去时间线，完整记录由 `GET /orders/:id` 提供。库存按型号分组，没有单件的型号返回 `units: []`。

`GET /orders`、`GET /admin/orders` 和 `GET /admin/pedal-units` 均可按页获取。省略分页参数时仍返回所有匹配记录。指定 `limit` 时范围为 1 至 100，可选的 `offset` 从 0 开始。库存按型号分页，同一型号的单件保持在一起。订单按创建时间、订单号倒序排列。

例如 `GET /admin/orders?status=pending&limit=20&offset=0` 在 `data` 同级返回 `pagination`，其中包含 `limit`、`offset` 和 `nextOffset`。将 `nextOffset` 作为下一次请求的 `offset`，它为 `null` 时已到末页。

### 响应格式

普通成功响应使用以下结构。

```json
{
  "data": {}
}
```

业务失败响应使用真实 HTTP status 和统一 body：

```json
{
  "error": {
    "code": "INSUFFICIENT_AVAILABILITY",
    "message": "No inventory remains for this rental period",
    "details": {}
  }
}
```

PostgreSQL `bigint` ID 在 JSON 和 TypeScript 边界使用字符串。

### 履约状态转换

服务端只允许以下单向状态边：

```text
pending ──> confirmed ──> packing ──> shipped ──> delivered ──> returned
   └──────> cancelled
```

- `returned` 和 `cancelled` 是终态；不允许跨级、回退或重复转换；
- 不支持的 body 目标值返回 `400 INVALID_ORDER_TRANSITION`；
- 目标值受支持但不适用于数据库当前状态时返回 `409 INVALID_ORDER_TRANSITION`；
- 库存不足时 `pending -> confirmed` 返回 `409 INSUFFICIENT_AVAILABILITY`；
- 每次成功转换在同一事务中更新状态并写入带 admin actor 的事件；
- 只有 `pending -> confirmed` 按订单、pedal、候选单件的固定顺序加锁并检查重叠分配，后续转换只锁定订单。

## 单件库存与分配

- `pedal_units` 是库存数量的唯一权威；目录 `stockCount` 由 `status = 'available'` 的单件计数派生；
- asset tag 必填并大小写不敏感唯一，厂家 serial number 可选并在存在时大小写不敏感唯一；
- 单件状态只包含 `available`、`maintenance`、`retired`；后两者不会成为新分配候选；
- `order_item_allocations` 独立记录订单项、单件、分配 admin 和时间，当前数量 1 由唯一 `order_item_id` 约束；
- 候选按单件 ID 排序，排除与 `confirmed`、`packing`、`shipped`、`delivered` 订单存在闭区间日期重叠的 allocation；
- `returned` 保留历史 allocation，但不阻止未来非重叠或归还后的订单复用该单件；
- customer 查询不 join、不选择、不返回 allocation、asset tag 或 serial number；admin 队列和详情返回 `allocatedUnit`。
- admin-only `GET /admin/pedal-units` 通过独立 inventory repository 返回型号分组、单件字符串 ID、asset tag、可选 serial、状态和时间戳；这是只读视图，不建立第二套库存权威。
- 只读入口没有 schema 变化，因此没有新增 migration；新增、补录序列号、状态转换与写入审计仍待后续独立设计和实现。

## Session 与安全边界

- 密码使用 bcrypt 验证；
- `/auth/dev-login` 只在 development 可用，只解析既有种子账号并验证其实际角色，其他环境返回 404；
- 服务端生成随机 token，浏览器收到 HttpOnly、SameSite=Lax cookie；
- production cookie 启用 Secure；
- 数据库只保存 token 的 SHA-256 hash 和过期时间；
- `requireUser` 与 `requireRole` 在 Hono middleware 中执行身份和角色检查；
- customer 订单按 `user_id` 限定，越权详情与不存在详情都返回 404；
- admin 状态转换由服务端状态机裁定并在 PostgreSQL 事务中写入事件；确认步骤额外锁定 pedal 与候选单件，按日期重叠重新检查分配。

当前原型尚未完成支付、CSRF 专项评估、限流、审计日志和生产部署。不要因为开发 session 已可用就视为生产安全审查完成。

## 目录结构

```text
src/
├── app.ts                 Hono 装配、CORS、依赖注入
├── server.ts              环境加载与端口监听
├── config/                环境和服务器配置
├── db/                    pool、migration、seed、SQL migrations
├── features/auth/         登录、session 和用户仓储
├── features/inventory/    单件只读查询和租期可用性规则
├── features/pedals/       catalog schema、route、repository
├── features/orders/       日期金额规则、route、订单事务
├── http/                  响应、参数校验和分页
└── middleware/            auth 和全局错误边界
```

feature route 通过 repository interface 接收依赖。快速 route 测试使用 mock repository；真实 SQL 和并发规则由 integration suite 验证。

## 验证

快速单元和路由测试，不要求数据库集成文件执行：

```bash
pnpm test
```

集成测试会创建并清理测试数据。请在已应用 001–005 迁移并导入样例数据的独立 PostgreSQL 测试库执行。下面的命令在未设置 `TEST_DATABASE_URL` 时停止，避免意外使用开发库。

```bash
DATABASE_URL="${TEST_DATABASE_URL:?请指定独立测试库}" pnpm test:integration
```

类型检查和生产依赖审计：

```bash
pnpm build
pnpm audit --prod
```

涉及 migration、Seed、session 或库存事务的修改不能只运行快速测试。
