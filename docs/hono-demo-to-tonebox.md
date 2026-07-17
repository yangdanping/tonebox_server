# 从 learn_hono 到 ToneBox：Hono 工程化学习桥

这份文档面向已经写过 Koa、刚完成最简 Hono CRUD demo 的开发者。目标不是一次解释所有工程细节，而是把 ToneBox 拆回你已经熟悉的几块，再按需要逐层加回去。

## 先说结论

learn_hono 的核心结构是：

1. 创建一个 Hono app。
2. 创建一个 author 子路由。
3. 子路由直接读写内存数组。
4. 用 Zod 校验请求体。
5. 在 index.ts 中挂载路由并启动服务。

ToneBox 没有改变这套核心。它只是在数据从“内存数组”换成 PostgreSQL 后，增加了可测试性、错误契约和启动配置。

你觉得“路由又封装了一层”，主要来自这个函数：

    createPedalsRoutes({ repository })

本质上就是一个普通的 TypeScript 工厂函数：接收 repository，创建 Hono 子路由，再把子路由返回。Hono 并未要求必须这样写。

## 一眼对比

| 关注点 | learn_hono demo | ToneBox | 属于什么 |
| --- | --- | --- | --- |
| 创建应用 | src/index.ts 中 new Hono() | src/app.ts 中 new Hono() | Hono 原生 |
| 子路由 | author.router.ts 中 new Hono() | createPedalsRoutes() 中 new Hono() | Hono 原生 + 工厂封装 |
| 路由挂载 | app.route('/author', author) | app.route('/', pedalsRoutes) | Hono 原生 |
| 请求上下文 | c.req.param / c.req.valid | c.req.valid | Hono 原生 |
| 返回 JSON | c.json(author) | c.json(ApiResponse.success(pedal), 200) | Hono 原生 + 项目响应契约 |
| 输入校验 | zValidator('json', schema) | zValidator('query'/'param', schema) | Hono 生态 |
| 数据来源 | data/mock.ts 的数组 | PostgreSQL repository | 项目工程化 |
| 启动服务 | index.ts 同时组装和 serve | app.ts 组装，server.ts 启动 | 项目工程化 |
| 错误处理 | 路由内直接返回 | app.notFound + app.onError | Hono 原生能力 |
| 测试 | 暂无 | app.request + mock repository | Hono 原生测试方式 |
| 客户端类型 | 未导出 | AppType + hc<AppType> | Hono RPC |

## 第一层：你已经会的 Hono

demo 的 author.router.ts 已经覆盖了最重要的 API：

    const author = new Hono()

    author.get('/:id', (c) => {
      const id = c.req.param('id')
      return c.json(...)
    })

ToneBox 路由的本质完全相同：

    const routes = new Hono()

    return routes.get('/pedals/:id', validatePedalId, async (c) => {
      const { id } = c.req.valid('param')
      const pedal = await repository.getPedalById(id)
      return c.json(ApiResponse.success(pedal), 200)
    })

先忽略 validatePedalId、repository 和 ApiResponse，剩下的仍然是：

    路径 -> Context -> handler -> Response

对应 Koa：

| Koa | Hono |
| --- | --- |
| ctx | c |
| ctx.params.id | c.req.param('id') |
| ctx.query | c.req.query() |
| ctx.request.body | await c.req.json() |
| ctx.body = value | return c.json(value) |
| ctx.status = 201 | return c.json(value, 201) |
| router.use(...) | app.use(...) |
| router.get(...) | app.get(...) |

## 第二层：为什么 createPedalsRoutes 要接收 repository

demo 直接导入一个全局数组：

    import { authors } from '../data/mock.ts'

这很适合学习，但路由和数据来源绑死了。要测试 author 路由，只能操作那一个数组。

ToneBox 改成：

    createPedalsRoutes({ repository })

路由只知道 repository 有这些能力：

    listPedals(filters)
    getPedalById(id)
    listToneTags()
    listPedalTypes()

它不知道数据来自 PostgreSQL、内存数组还是测试 mock。

这就是“依赖注入”，但你可以先把它理解成更朴素的一句话：

> 把路由要用的工具作为函数参数传进来。

在生产环境，app.ts 传入 PostgreSQL repository；在测试中，pedals.routes.test.ts 传入 vi.fn() mock。这样测试不会启动服务器，也不会碰数据库。

如果项目仍然只是十几行 demo，这层没有必要。ToneBox 已经有真实 SQL 和未来 auth/order，因此这层的收益开始大于成本。

## 第三层：一次 GET /pedals/:id 的完整数据流

~~~mermaid
flowchart LR
  A["HTTP GET /pedals/1"] --> B["server.ts: Node serve"]
  B --> C["app.ts: middleware + route mount"]
  C --> D["pedals.routes.ts: Zod param validation"]
  D --> E["repository.getPedalById('1')"]
  E --> F["pedals.repo.ts: parameterized SQL"]
  F --> G["PostgreSQL"]
  G --> H["mapPedal: database row -> API object"]
  H --> I["ApiResponse.success"]
  I --> J["c.json(..., 200)"]
~~~

逐步看：

1. server.ts 只负责读取 host/port 并把 app.fetch 交给 Node server。
2. app.ts 注册 CORS、health、feature routes、404 和全局错误处理。
3. pedals.routes.ts 用 zValidator 检查 id。
4. 校验后的 id 保持字符串，避免 PostgreSQL BIGINT 被 JavaScript number 截断。
5. pedals.repo.ts 使用参数化 SQL 查询。
6. mapPedal 把 snake_case 数据库字段转换成 camelCase API 字段。
7. ApiResponse 统一生成 { data }。
8. c.json 显式决定 HTTP 200。

## 第四层：统一响应封装到底要不要

要。ToneBox 现在已经使用统一响应封装：

    ApiResponse.success(data)
    ApiResponse.error(code, message, details)

之前不建议的是“照搬旧 Koa Result class 的全部语义”，不是反对统一响应。

旧写法容易把两件事混在一起：

1. HTTP 状态，例如 200、400、404。
2. 响应 JSON 中的业务字段，例如 code、message。

旧项目中曾出现把字符串消息传给 code 参数，以及返回 Result.fail() 却没有设置 HTTP 4xx 的情况。class 只能集中代码，不能自动阻止位置参数误用。

ToneBox 选择：

    return c.json(ApiResponse.success(data), 200)
    return c.json(ApiResponse.error('PEDAL_NOT_FOUND', 'Pedal not found'), 404)

优点：

- 仍然保留你习惯的统一响应起手式。
- JSON 结构集中管理。
- HTTP 状态保持显式，监控、浏览器和客户端都能正确识别。
- helper 不依赖 Hono Context，单元测试简单。
- 泛型 data 类型可以继续被 Hono RPC 推断。

为什么用普通对象而不是 class：

- 没有实例状态。
- 不需要继承或多态。
- ApiResponse 只是两个纯函数的命名空间。

改成 static class 在技术上完全可行，但不会带来额外正确性。这里是偏好选择，不是 Hono 限制。

health、OPTIONS 204、文件流等协议或基础设施响应可以不使用业务 envelope。

## 第五层：Zod 从 demo 怎么迁移过来

demo 已经使用：

    zValidator('json', createAuthorSchema)
    const data = c.req.valid('json')

ToneBox 只是换了校验目标：

    zValidator('query', pedalFiltersQuerySchema)
    zValidator('param', pedalIdParamSchema)

Hono 支持的常见 target：

- json：JSON body。
- query：查询字符串。
- param：路径参数。
- form：表单。
- header：请求头。

校验通过后统一使用 c.req.valid(target)，不要再从原始请求中读取同一份数据。

ToneBox 还给 validator 添加了 hook，用于把 Zod 默认错误转换为统一 ApiResponse.error 结构。这是项目契约，不是学习 Hono 的前置知识。

## 第六层：app.ts 和 server.ts 为什么拆开

demo 的 index.ts 同时做两件事：

1. 创建并配置 app。
2. 启动端口监听。

ToneBox 拆成：

- app.ts：创建完整 Hono app，可以被测试直接 import。
- server.ts：加载运行环境并启动 Node server。

因此测试可以直接：

    const res = await app.request('/health')

不需要监听真实端口，不需要 fetch localhost，也不会发生端口冲突。

这不是 Hono 必须的目录结构，但属于非常低成本的工程化升级。

## 第七层：route -> repository，中间为什么没有 service

当前 catalog 只是只读查询：

    route -> repository -> PostgreSQL

没有价格计算、权限判断、库存事务或状态流转，所以暂时不加 service。为了“看起来像大型项目”而增加空 service，只会让学习曲线更陡。

以后进入订单创建时，才会变成：

    route -> service -> repository -> PostgreSQL

service 负责：

- 登录与权限规则。
- 库存检查和 row lock。
- 租期与金额计算。
- transaction commit/rollback。

这也是 ToneBox 当前没有过度设计的地方。

## 建议阅读顺序

第一遍只看 Hono 骨架：

1. learn_hono/src/routes/author.router.ts
2. ToneBox src/features/pedals/pedals.routes.ts
3. ToneBox src/app.ts
4. ToneBox src/server.ts

第二遍看“为什么可测试”：

1. src/features/pedals/pedals.repo.ts 顶部的 PedalsRepository 类型。
2. src/features/pedals/pedals.routes.test.ts 中的 createRepository mock。
3. src/app.test.ts 中的 app.request。

第三遍再看数据库：

1. src/db/pool.ts
2. src/features/pedals/pedals.repo.ts 的 SQL。
3. src/db/migrations
4. src/features/pedals/pedals.repo.integration.test.ts

## 现在可以先不学

- migration runner 的并发与 checksum。
- 订单库存锁和事务。
- cookie session、CSRF、credentials CORS。
- PostgreSQL JSONB 索引策略。
- Hono RPC 的高级 response union 类型。
- Private Network Access 浏览器兼容细节。

先吃透这五个概念就够了：

1. app.route() 如何组合子路由。
2. app.use() 的中间件执行顺序。
3. c.req.valid() 如何读取已校验输入。
4. c.json() 如何同时表达 body 和 HTTP status。
5. app.request() 如何无端口测试 Hono。

## 一个容易忽略的 demo 小细节

learn_hono 的 author.router.ts 注释写的是通过 /authors 挂载，但 index.ts 实际使用：

    app.route('/author', author)

因此实际路径是 /author 和 /author/:id。学习时以 index.ts 的 mount path 为准。
