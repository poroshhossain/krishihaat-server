# KrishiHaat Server — Database Design

> **Status:** Design proposal. No schema code was changed in this phase.
> **Authority:** Field specs come from `MEMORY.md` and the field tables currently in `src/modules/*/*.model.ts`. Items marked **[ASSUMPTION]** require confirmation against Assignment 10 (see `PROJECT_ANALYSIS.md`, A1).

## 1. Collection inventory

| #   | Business collection              | Mongoose model | Owner / writer      | Purpose                                             |
| --- | -------------------------------- | -------------- | ------------------- | --------------------------------------------------- |
| 1   | `user` (application **`users`**) | `User`         | Better Auth + admin | Every account, role, profile, operator verification |
| 2   | `crops`                          | `Crop`         | Admin               | Master crop catalog                                 |
| 3   | `batches`                        | `Batch`        | Verified operator   | One upcoming harvest of one crop                    |
| 4   | `orders`                         | `Order`        | User                | Buyer pre-order of N kg from one batch              |
| 5   | `payments`                       | `Payment`      | Stripe Checkout flow     | Every transaction record                            |

**Critical mapping note:** Better Auth's MongoDB adapter uses the singular `user` collection. The Mongoose `User` model maps to `collection: "user"`, so there is **one** user collection, not `users` + `user`. Auth-managed `session`, `account`, `verification`, and `jwks` collections are not business collections and are not counted.

**Resolved:** the former `src/modules/ai/ai.model.ts` (`aiinsights`, a sixth collection) has been deleted. `ai.service.ts` no longer persists anything (decision D-03). The five Mongoose models are the only application models.

## 2. Relationship map

```
BetterAuth user (collection: user)
   │  role / isVerified / profile snapshots referenced by e-mail
   ├──(operatorEmail)──────> batches.operatorEmail        [denormalized snapshot]
   └──(buyerEmail)─────────> orders.buyerEmail            [denormalized snapshot]

crops ──1────< batches               batches.cropId  -> crops._id
                  │
                  └──1────< orders   orders.batchId -> batches._id
                                │
                                └──1────< payments   payments.orderId -> orders._id
                                           payments.batchId  -> batches._id
```

- References are stored as `ObjectId` with `ref` where a real relationship exists (`cropId`, `batchId`, `orderId`).
- Operator/buyer identity is currently a **string snapshot** (`operatorEmail`, `buyerEmail`) as specified in `MEMORY.md`, not an ObjectId reference.
  - **[ASSUMPTION / A-additional]** Add `operatorId` and `buyerId` ObjectId references? Doing so would add fields beyond the documented schema; it is not proposed here without confirmation. Snapshots preserve history after profile edits/deletion, but e-mail-based joins are fragile.

## 3. Schema: `users` (collection `user`, Better Auth managed)

| Field                     | Type        | Required / Default | Constraints                 | Notes                                                       |
| ------------------------- | ----------- | ------------------ | --------------------------- | ----------------------------------------------------------- |
| `_id`                     | ObjectId    | auto               | —                           | Better Auth subject (`sub`)                                 |
| `name`                    | String      | required           | trim                        | Better Auth basic profile                                   |
| `email`                   | String      | required           | unique, lowercase, trim     | Better Auth login identity                                  |
| `emailVerified`           | Boolean     | `false`            | —                           | Better Auth managed                                         |
| `image`                   | String      | optional           | trim                        | ImgBB/host URL                                              |
| `role`                    | String enum | `user`             | `user`, `operator`, `admin` | `additionalFields`; never client-writable on profile update |
| `phone`                   | String      | optional           | trim                        | Contact number                                              |
| `district`                | String enum | optional           | one of 64 BD districts      | Confirm spelling (A16)                                      |
| `address`                 | String      | optional           | trim                        | Delivery/farm address                                       |
| `farmName`                | String      | optional           | trim                        | Operators only                                              |
| `isVerified`              | Boolean     | `false`            | —                           | Operators only; admin sets `true`                           |
| `createdAt` / `updatedAt` | Date        | timestamps         | —                           | Better Auth also manages these                              |

**Invariants**

- `role === "operator"` and `isVerified === true` is the gate for batch creation.
- Only an admin may change `role` or `isVerified` (A18).
- No application code may create a second user collection.

**Indexes**

| Name                  | Keys                         | Unique | Purpose                                         |
| --------------------- | ---------------------------- | ------ | ----------------------------------------------- |
| `email_1`             | `{ email: 1 }`               | yes    | Better Auth login / lookup (created by adapter) |
| `role_1_isVerified_1` | `{ role: 1, isVerified: 1 }` | no     | Admin verification queue                        |
| `createdAt_-1`        | `{ createdAt: -1 }`          | no     | Paginated user listing                          |

## 4. Schema: `crops`

| Field                     | Type        | Required / Default | Constraints                                                            |
| ------------------------- | ----------- | ------------------ | ---------------------------------------------------------------------- |
| `_id`                     | ObjectId    | auto               | —                                                                      |
| `name`                    | String      | required           | unique, trim                                                           |
| `category`                | String enum | required           | `Fruit`, `Vegetable`, `Rice & Grain`, `Fish`, `Honey & Dairy`, `Spice` |
| `image`                   | String      | optional           | URL                                                                    |
| `season`                  | String      | optional           | e.g. `May to July`                                                     |
| `description`             | String      | optional           | trim                                                                   |
| `isActive`                | Boolean     | `true`             | Inactive crops cannot be used for new batches                          |
| `createdAt` / `updatedAt` | Date        | timestamps         | —                                                                      |

**Indexes**

| Name                      | Keys                             | Unique | Purpose                   |
| ------------------------- | -------------------------------- | ------ | ------------------------- |
| `name_1`                  | `{ name: 1 }`                    | yes    | Duplicate crop prevention |
| `category_1_isActive_1`   | `{ category: 1, isActive: 1 }`   | no     | Public catalog filtering  |
| `isActive_1_createdAt_-1` | `{ isActive: 1, createdAt: -1 }` | no     | Default browse list       |

**Delete semantics (implemented):** `DELETE /api/crops/:id` is rejected with `409 CONFLICT` when any batch references the crop; otherwise admins may hard-delete it. Deactivation via `isActive: false` is available through `PATCH`. New batches reject inactive crops.

## 5. Schema: `batches`

| Field                                       | Type                | Required / Default | Constraints                                           |
| ------------------------------------------- | ------------------- | ------------------ | ----------------------------------------------------- |
| `_id`                                       | ObjectId            | auto               | —                                                     |
| `cropId`                                    | ObjectId ref `Crop` | required           | Source crop                                           |
| `cropName`                                  | String              | required           | Snapshot of crop                                      |
| `category`                                  | String              | required           | Snapshot of crop category                             |
| `title`                                     | String              | required           | e.g. `Rajshahi Himsagar Mango, early harvest`         |
| `description`                               | String              | optional           | Farm/quality/packing details                          |
| `image`                                     | String              | optional           | Batch image URL                                       |
| `district`                                  | String              | required           | Grown location                                        |
| `harvestDate`                               | Date                | required           | Orders close on this date                             |
| `totalKg`                                   | Number              | required           | `min: 0`                                              |
| `availableKg`                               | Number              | required           | `0 ≤ availableKg ≤ totalKg`; initialized to `totalKg` |
| `pricePerKg`                                | Number              | required           | `min: 0`, BDT                                         |
| `minOrderKg`                                | Number              | required           | `min: 0`                                              |
| `deliveryCharge`                            | Number              | `0`                | `min: 0`, flat per order                              |
| `status`                                    | String enum         | `open`             | `open`, `dispatched`, `delivered`, `cancelled`        |
| `operatorName`, `operatorEmail`, `farmName` | String              | required           | Snapshot of logged-in operator                        |
| `createdAt` / `updatedAt`                   | Date                | timestamps         | —                                                     |

**Invariants**

- `availableKg` may only change through the atomic payment path (BR-06/BR-10). It must be excluded from all client-editable update schemas.
- New batch requires a verified operator and an active crop (BR-04/BR-05).
- A batch with `status !== "open"` cannot accept new orders.

**Indexes**

| Name                           | Keys                                  | Unique | Purpose                                   |
| ------------------------------ | ------------------------------------- | ------ | ----------------------------------------- |
| `cropId_1`                     | `{ cropId: 1 }`                       | no     | Batch list by crop / `$lookup` from crops |
| `status_1_harvestDate_1`       | `{ status: 1, harvestDate: 1 }`       | no     | Public "open harvests" browse             |
| `operatorEmail_1_createdAt_-1` | `{ operatorEmail: 1, createdAt: -1 }` | no     | Operator's own batches                    |
| `district_1_status_1`          | `{ district: 1, status: 1 }`          | no     | District filter                           |
| `harvestDate_1`                | `{ harvestDate: 1 }`                  | no     | Upcoming harvest sorting / closing logic  |

## 6. Schema: `orders`

| Field                                               | Type                       | Required / Default | Constraints                                                              |
| --------------------------------------------------- | -------------------------- | ------------------ | ------------------------------------------------------------------------ |
| `_id`                                               | ObjectId                   | auto               | —                                                                        |
| `batchId`                                           | ObjectId ref `Batch`       | required           | Source batch                                                             |
| `batchTitle`, `cropName`, `image`, `harvestDate`    | Mixed/String/Date snapshot | as specified       | Copied from batch at order time                                          |
| `operatorEmail`, `farmName`                         | String                     | optional           | Snapshot                                                                 |
| `buyerName`, `buyerEmail`                           | String                     | required           | From authenticated user, never from body                                 |
| `buyerPhone`, `deliveryAddress`, `deliveryDistrict` | String                     | optional           | From order form                                                          |
| `quantityKg`                                        | Number                     | required           | `≥ minOrderKg`                                                           |
| `pricePerKg`, `deliveryCharge`                      | Number                     | required           | Copied from batch at order time                                          |
| `totalAmount`                                       | Number                     | required           | Server-derived: `quantityKg × pricePerKg + deliveryCharge`               |
| `status`                                            | String enum                | `pending`          | `pending`, `confirmed`, `dispatched`, `delivered`, `failed`, `cancelled` |
| `paymentStatus`                                     | String enum                | `unpaid`           | `unpaid`, `paid`, `refund_pending`                                       |
| `tranId`                                            | String                     | required           | unique internal reference included in Stripe metadata                              |
| `createdAt` / `updatedAt`                           | Date                       | timestamps         | —                                                                        |

**Invariants**

- Prices and totals are never accepted from the client; they are re-read from the batch on order creation **[and again on payment initiation — proposed]**.
- `totalAmount` hook already recomputes from `quantityKg`, `pricePerKg`, `deliveryCharge` (Phase 1 baseline).
- Order status transitions follow the batch (exact mapping A5) and payment result.

**Indexes**

| Name                           | Keys                                  | Unique | Purpose                       |
| ------------------------------ | ------------------------------------- | ------ | ----------------------------- |
| `tranId_1`                     | `{ tranId: 1 }`                       | yes    | Idempotency / callback lookup |
| `batchId_1_status_1`           | `{ batchId: 1, status: 1 }`           | no     | Orders per batch              |
| `buyerEmail_1_createdAt_-1`    | `{ buyerEmail: 1, createdAt: -1 }`    | no     | Buyer history                 |
| `operatorEmail_1_createdAt_-1` | `{ operatorEmail: 1, createdAt: -1 }` | no     | Operator dashboard            |
| `paymentStatus_1_status_1`     | `{ paymentStatus: 1, status: 1 }`     | no     | Unpaid/failed queues          |
| `createdAt_-1`                 | `{ createdAt: -1 }`                   | no     | Admin listing                 |

## 7. Schema: `payments`

| Field                                     | Type                 | Required / Default | Constraints                               |
| ----------------------------------------- | -------------------- | ------------------ | ----------------------------------------- |
| `_id`                                     | ObjectId             | auto               | —                                         |
| `orderId`                                 | ObjectId ref `Order` | required           | Paid order                                |
| `batchId`                                 | ObjectId ref `Batch` | required           | Paid batch                                |
| `tranId`                                  | String               | required           | unique, same as order                     |
| `valId`                                   | String               | optional           | Stripe Checkout Session ID |
| `amount`                                  | Number               | required           | BDT                                       |
| `currency`                                | String               | `BDT`              | —                                         |
| `status`                                  | String enum          | required           | `VALID`, `FAILED`, `CANCELLED`            |
| `cardType`                                | String               | optional           | e.g. `VISA-BrAC Bank`                     |
| `buyerEmail`, `operatorEmail`, `cropName` | String               | optional           | History/analytics snapshots               |
| `createdAt` / `updatedAt`                 | Date                 | timestamps         | —                                         |

**Invariants**

- `status` has no `PENDING` value; creation timing is A8.
- A `VALID` payment must be unique per `tranId`; unique index is the idempotency backbone.
- `amount` must equal `order.totalAmount` after server-side validation.

**Indexes**

| Name                      | Keys                             | Unique | Purpose                                     |
| ------------------------- | -------------------------------- | ------ | ------------------------------------------- |
| `tranId_1`                | `{ tranId: 1 }`                  | yes    | Idempotent callback processing              |
| `orderId_1`               | `{ orderId: 1 }`                 | no     | Payment history of an order (uniqueness A9) |
| `batchId_1_status_1`      | `{ batchId: 1, status: 1 }`      | no     | Batch revenue                               |
| `cropName_1_createdAt_-1` | `{ cropName: 1, createdAt: -1 }` | no     | Crop analytics                              |
| `status_1_createdAt_-1`   | `{ status: 1, createdAt: -1 }`   | no     | Failed/cancelled monitoring                 |
| `createdAt_-1`            | `{ createdAt: -1 }`              | no     | Admin listing                               |

## 8. Atomicity and concurrency design (see `PAYMENT_FLOW.md`)

- MongoDB multi-document transactions (`session.withTransaction`) span `payments`, `orders`, and `batches`.
- Stock is deducted with a compare-and-set update:
  `Batch.findOneAndUpdate({ _id, status: "open", availableKg: { $gte: qty } }, { $inc: { availableKg: -qty } }, { session, new: true })`
  A `null` result means insufficient stock or closed batch → abort, no order/payment is marked paid.
- Idempotency: unique `tranId` on `payments` and a conditional `Order.findOneAndUpdate({ paymentStatus: "unpaid" }, …)` ensure exactly one successful fulfillment even if IPN + redirect + retries arrive concurrently.
- **Deployment requirement — confirmed (A7):** MongoDB runs as a replica set / Atlas, so multi-document transactions are available. A standalone local `mongod` would not work; local development must still use a single-node replica set.
- **Stock timing — confirmed (A6):** deduction happens only in this validated-payment transaction; no order-time reservation field is added.

## 9. MongoDB aggregation query designs

These are designs only; no aggregation code is implemented in this phase.

1. **Public browse: open batches with crop data**
   `batches.aggregate([{ $match: { status: "open", harvestDate: { $gte: now } } }, { $lookup: { from: "crops", localField: "cropId", foreignField: "_id", as: "crop" } }, { $unwind: "$crop" }, { $project: { title: 1, availableKg: 1, pricePerKg: 1, "crop.name": 1 } }, { $sort: { harvestDate: 1 } }, { $skip }, { $limit }])`
   Supported by `status_1_harvestDate_1`.

2. **Operator dashboard: per-batch revenue**
   `orders.aggregate([{ $match: { operatorEmail: email, paymentStatus: "paid" } }, { $group: { _id: "$batchId", kgSold: { $sum: "$quantityKg" }, revenue: { $sum: "$totalAmount" }, orders: { $sum: 1 } } }, { $lookup: { from: "batches", localField: "_id", foreignField: "_id", as: "batch" } }, { $unwind: "$batch" }, { $project: { title: "$batch.title", kgSold: 1, revenue: 1, orders: 1 } }])`
   Supported by `operatorEmail_1_createdAt_-1`.

3. **Admin: revenue by crop**
   `payments.aggregate([{ $match: { status: "VALID" } }, { $group: { _id: "$cropName", amount: { $sum: "$amount" }, transactions: { $sum: 1 } } }, { $sort: { amount: -1 } }])`
   Supported by `status_1_createdAt_-1`.

4. **Buyer order history with current batch state**
   `orders.aggregate([{ $match: { buyerEmail: email } }, { $sort: { createdAt: -1 } }, { $skip }, { $limit }, { $lookup: { from: "batches", localField: "batchId", foreignField: "_id", as: "batch" } }, { $unwind: "$batch" }, { $project: { totalAmount: 1, status: 1, paymentStatus: 1, "batch.status": 1, "batch.availableKg": 1 } }])`
   Supported by `buyerEmail_1_createdAt_-1`.

5. **Oversell audit / reconciliation**
   `batches.aggregate([{ $match: { status: "open" } }, { $lookup: { from: "orders", localField: "_id", foreignField: "batchId", pipeline: [{ $match: { paymentStatus: "paid" } }, { $group: { _id: null, kg: { $sum: "$quantityKg" } } }], as: "paid" } }, { $project: { totalKg: 1, availableKg: 1, paidKg: { $ifNull: [{ $first: "$paid.kg" }, 0] }, discrepancy: { $subtract: ["$availableKg", { $subtract: ["$totalKg", { $ifNull: [{ $first: "$paid.kg" }, 0] }] }] } } }])`
   Detects drift between stock and paid orders.

6. **Crop popularity / demand**
   `orders.aggregate([{ $group: { _id: "$cropName", kgOrdered: { $sum: "$quantityKg" }, buyers: { $addToSet: "$buyerEmail" } } }, { $project: { kgOrdered: 1, buyers: { $size: "$buyers" } } }, { $sort: { kgOrdered: -1 } }, { $limit: 10 }])`

7. **Operator verification queue**
   `users.aggregate([{ $match: { role: "operator", isVerified: false } }, { $project: { name: 1, email: 1, farmName: 1, district: 1, createdAt: 1 } }, { $sort: { createdAt: 1 } }])`
   Supported by `role_1_isVerified_1`.

## 10. Migration, seeding, and operational notes

- Mongoose `pre("validate")` hooks currently set `availableKg = totalKg` and recompute `totalAmount`; these are client-independent invariants and are retained.
- Indexes are declared explicitly with `schema.index({...}, { name })` rather than inline `unique: true`, so index names match this document exactly and Mongoose does not emit duplicate-index warnings.
- Numeric fields reject `NaN`/`Infinity` through `src/utils/validators.ts`; `availableKg` additionally validates `≤ totalKg`.
- `payments.currency` is an enum restricted to `BDT`.
- `src/database.test.ts` connects to a temporary MongoDB, asserts the exact collection set (`batches`, `crops`, `orders`, `payments`, `user`), verifies every index, and exercises validation, uniqueness, defaults and `populate()` references.
- Admin bootstrap: create the account through Better Auth on the client, then set `role: "admin"` directly in the database or via an admin-only endpoint (A18). Do not ship credentials in source control.
- Index creation should be explicit (`createIndexes`) rather than relying only on `autoIndex` in production.
- No hardcoded credentials; all connection and integration settings stay in environment variables.
