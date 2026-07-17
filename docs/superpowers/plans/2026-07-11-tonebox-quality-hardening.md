# ToneBox Catalog Quality Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Resolve the reviewed catalog API, seed security, PostgreSQL indexing, integration-test, and learning-documentation gaps before starting the next ToneBox feature phase.

**Architecture:** Keep the existing Hono feature-router and repository boundary. Add a small typed API response envelope, Zod request schemas, string IDs at the PostgreSQL BIGINT boundary, a safe development-only seed policy, and a forward-only migration that removes the ineffective search index.

**Tech Stack:** TypeScript 6, Hono 4, Zod 4, @hono/zod-validator, PostgreSQL 18, pg, Vitest 4, pnpm 11.

## Global Constraints

- Preserve all pre-existing uncommitted user changes; do not revert or overwrite them.
- Do not create commits unless the user explicitly requests them.
- Keep the current public route paths: /health, /pedals, /pedals/:id, /tone-tags, and /pedal-types.
- Keep /health and protocol responses outside the business JSON envelope.
- Use { data } for successful business responses and { error: { code, message, details } } for failures.
- Keep HTTP status codes explicit at the Hono route or global error boundary.
- Do not implement auth, order creation, cart, checkout, or admin behavior in this phase.
- Use forward-only migrations; do not edit the already-applied 001_initial.sql.

---

### Task 1: Typed API Envelope, Validation, and RPC Schema

**Files:**
- Create: src/http/api-response.ts
- Create: src/http/api-response.test.ts
- Create: src/features/pedals/pedals.schemas.ts
- Create: src/middleware/error.test.ts
- Modify: src/middleware/error.ts
- Modify: src/features/pedals/pedals.routes.ts
- Modify: src/features/pedals/pedals.routes.test.ts
- Modify: src/features/pedals/pedals.repo.ts
- Modify: src/features/pedals/pedals.types.ts
- Modify: src/app.ts
- Modify: src/app.test.ts

**Interfaces:**
- Produces: ApiResponse.success<T>(data).
- Produces: ApiResponse.error(code, message, details?).
- Produces: validated query data through c.req.valid('query').
- Produces: validated string IDs through c.req.valid('param').id.
- Produces: export type AppType = typeof app with a non-empty Hono route schema.

- [x] **Step 1: Write failing response and error-boundary tests**

    expect(ApiResponse.success({ id: '1' })).toEqual({ data: { id: '1' } })
    expect(ApiResponse.error('NOT_FOUND', 'Not found')).toEqual({
      error: { code: 'NOT_FOUND', message: 'Not found', details: {} },
    })

Add an HTTPException(401) Hono test that expects JSON with error.code = HTTP_ERROR and HTTP 401.

- [x] **Step 2: Run the focused tests and verify RED**

    pnpm --pm-on-fail=ignore test src/http/api-response.test.ts src/middleware/error.test.ts

Expected: FAIL because the response module and normalized exception behavior do not exist.

- [x] **Step 3: Implement the minimal response helper and error normalization**

    export const ApiResponse = {
      success<T>(data: T) {
        return { data }
      },
      error(code: string, message: string, details: Record<string, unknown> = {}) {
        return { error: { code, message, details } }
      },
    }

handleError must convert HTTPException into the same JSON shape while preserving error.status.

- [x] **Step 4: Write failing route validation and string-ID tests**

Cover invalid boolean query values, overlong search text, non-numeric IDs, zero IDs, IDs larger than PostgreSQL signed BIGINT, and repository calls receiving IDs as strings.

- [x] **Step 5: Run route tests and verify RED**

    pnpm --pm-on-fail=ignore test src/features/pedals/pedals.routes.test.ts

Expected: FAIL because validation is still manual and IDs are converted to number.

- [x] **Step 6: Add Zod schemas and chain Hono routes**

Use maximum lengths of 60 for type/toneTag and 120 for q. Validate id as a positive decimal string no larger than 9223372036854775807, and keep it as a string through the repository boundary. Return explicit 200, 400, and 404 statuses.

- [x] **Step 7: Preserve top-level Hono route inference**

Return the chained app.get(...).route(...) value from createApp, export AppType, and add a compile-time hc<AppType> assertion in src/app.test.ts.

- [x] **Step 8: Run focused and full tests**

    pnpm --pm-on-fail=ignore test
    pnpm --pm-on-fail=ignore build

Expected: all tests pass and tsc --noEmit exits 0.

### Task 2: Safe Seed Credentials

**Files:**
- Create: src/db/seed-users.ts
- Create: src/db/seed-users.test.ts
- Modify: src/db/seed.ts
- Modify locally: .env.development only when SEED_USER_PASSWORD is absent

**Interfaces:**
- Produces: assertSeedEnvironment(env).
- Produces: getSeedUserPassword(env).
- Produces: seedUser(client, username, role, displayName, password) that never overwrites an existing password hash.

- [x] **Step 1: Write failing seed policy tests**

Test that every non-development environment throws, missing/short development passwords throw, valid development passwords pass, and existing users are updated without password_hash in the SQL statement.

- [x] **Step 2: Run the focused test and verify RED**

    pnpm --pm-on-fail=ignore test src/db/seed-users.test.ts

Expected: FAIL because the seed-user module does not exist.

- [x] **Step 3: Implement the minimal seed policy**

Require NODE_ENV=development and a SEED_USER_PASSWORD of at least 12 characters, hash only when inserting a missing demo user, and update only the existing user's role/profile.

- [x] **Step 4: Add a local development secret without exposing it**

Generate and append SEED_USER_PASSWORD to ignored .env.development only if the key is absent. Do not modify .env.production.

- [x] **Step 5: Run the focused test and a real seed**

    pnpm --pm-on-fail=ignore test src/db/seed-users.test.ts
    pnpm --pm-on-fail=ignore db:seed

Expected: tests pass, seed commits, users remain 2, and pedals remain 7.

### Task 3: PostgreSQL Migration and Repository Integration Test

**Files:**
- Create: src/db/migrations/002_drop_unused_catalog_search_index.sql
- Create: src/features/pedals/pedals.repo.integration.test.ts
- Modify: package.json

**Interfaces:**
- Produces: migration 002_drop_unused_catalog_search_index.sql.
- Produces: package script test:integration.

- [x] **Step 1: Add the forward-only migration**

    drop index if exists pedals_catalog_search_idx;

- [x] **Step 2: Apply and verify the migration**

    pnpm --pm-on-fail=ignore db:migrate

Verify schema_migrations contains 002_drop_unused_catalog_search_index.sql and pg_indexes no longer contains pedals_catalog_search_idx.

- [x] **Step 3: Add read-only repository integration coverage**

The explicit integration script must query the real development database and verify list filtering, detail lookup, reference-data lists, JSONB mapping, numeric money strings, and string IDs.

- [x] **Step 4: Run the integration suite**

    pnpm --pm-on-fail=ignore test:integration

Expected: all repository integration tests pass against tonebox.

### Task 4: Hono Learning Bridge

**Files:**
- Create: docs/hono-demo-to-tonebox.md

- [x] **Step 1: Document the upgrade ladder**

Compare learn_hono/src/routes/author.router.ts with the ToneBox route factory, Zod schemas, app/server split, dependency injection, repository mapping, response envelope, global errors, tests, and RPC typing.

- [x] **Step 2: Explain the request flow**

Include a diagram for GET /pedals/:id and explicit Koa-to-Hono concept mappings. Mark each layer as Hono-native, project-specific, or safe to postpone.

- [x] **Step 3: Review the guide for learning order**

Ensure a learner can start from new Hono(), understand why createPedalsRoutes({ repository }) is a factory, and identify the next three files to read.

### Task 5: Handoff and Final Verification

**Files:**
- Modify: handoff-tonebox-catalog-db-api.md

- [x] **Step 1: Replace stale snapshot data**

Set the date to 2026-07-11, record database tonebox, migration count 2, pedal count 7, current routes, and current branch.

- [x] **Step 2: Add a completed optimization checklist**

Record the API response helper, HTTPException normalization, Zod validation, string IDs, Hono RPC typing, seed policy, migration, repository integration tests, and learning guide.

- [x] **Step 3: Separate deferred work**

List auth/CORS credentials, order transaction and inventory locking, pagination threshold, and frontend catalog integration as explicitly not completed in this phase.

- [x] **Step 4: Run complete verification**

    pnpm --pm-on-fail=ignore test
    pnpm --pm-on-fail=ignore test:integration
    pnpm --pm-on-fail=ignore build
    git diff --check

Also verify database counts, migration rows, and pedal indexes with read-only psql queries.
