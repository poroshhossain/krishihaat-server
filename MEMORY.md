# KrishiHaat — Design Memory

> Read this before writing code. This is the source of truth for the data model.

## Stakeholders

KrishiHaat has exactly **3 stakeholders**: **User** (buyer), **Operator** (verified farmer), and **Admin**.

## Collections

KrishiHaat uses **exactly 5 MongoDB collections for its own data**. Create one Mongoose model for each one **inside its own module** under `src/modules/`.

| #   | Collection | Created / Updated By                           | Primary Purpose                                                                            |
| --- | ---------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | `users`    | BetterAuth (Register) / Update Profile / Admin | Every account, its role and profile; operators also have a farm name and a `verified` flag |
| 2   | `crops`    | Admin (full CRUD)                              | Master list of crops that batches are created from (like stations in the module)           |
| 3   | `batches`  | Created and managed by a verified Operator     | One upcoming harvest of one crop, with kg capacity and price                               |
| 4   | `orders`   | Created by a User; status follows the batch    | A buyer's pre-order of N kg from one batch                                                 |
| 5   | `payments` | Created by the SSLCommerz payment flow         | Every transaction record (valid, failed or cancelled)                                      |

## BetterAuth note

BetterAuth's MongoDB adapter stores users in its own **`user`** collection and also auto-creates **`session`**, **`account`** and **`verification`** collections.

- Treat BetterAuth's `user` collection as **our `users` collection**.
- Add our extra fields through BetterAuth **`additionalFields`**.
- The auto-created auth collections (`session`, `account`, `verification`) are **not** counted in the 5 above.
- The Mongoose `User` model therefore maps to the singular `user` collection via `collection: "user"`.

## `users` field spec (implemented in `src/modules/user/user.model.ts`)

| Field                    | Type     | Description                                                    |
| ------------------------ | -------- | -------------------------------------------------------------- |
| `_id`                    | ObjectId | Auto generated                                                 |
| `name`, `email`, `image` | String   | Basic profile (image uploaded through ImgBB or any image host) |
| `role`                   | String   | `'user' \| 'operator' \| 'admin'` (default `'user'`)           |
| `phone`                  | String   | Contact number                                                 |
| `district`               | String   | One of the 64 districts of Bangladesh                          |
| `address`                | String   | Delivery address (users) or farm address (operators)           |
| `farmName`               | String   | Operators only, e.g. "Barind Mango Growers"                    |
| `isVerified`             | Boolean  | Operators only. `false` on register; Admin sets it to `true`   |
| `createdAt`              | Date     | Account creation time (from `timestamps: true`)                |

`emailVerified` and `updatedAt` also exist because BetterAuth manages them on the `user` collection.

## `crops` field spec (`src/modules/crop/crop.model.ts`)

| Field         | Type     | Description                                                                        |
| ------------- | -------- | ---------------------------------------------------------------------------------- |
| `_id`         | ObjectId | Auto generated                                                                     |
| `name`        | String   | Unique, e.g. "Himsagar Mango"                                                      |
| `category`    | String   | `'Fruit' \| 'Vegetable' \| 'Rice & Grain' \| 'Fish' \| 'Honey & Dairy' \| 'Spice'` |
| `image`       | String   | Crop image URL                                                                     |
| `season`      | String   | e.g. "May to July"                                                                 |
| `description` | String   | Short description                                                                  |
| `isActive`    | Boolean  | Inactive crops cannot be used for new batches (default `true`)                     |
| `createdAt`   | Date     | Creation time                                                                      |

## `batches` field spec (`src/modules/batch/batch.model.ts`)

| Field                                       | Type     | Description                                                               |
| ------------------------------------------- | -------- | ------------------------------------------------------------------------- |
| `_id`                                       | ObjectId | Auto generated                                                            |
| `cropId`                                    | ObjectId | Reference to `crops`                                                      |
| `cropName`, `category`                      | String   | Copied from the crop                                                      |
| `title`                                     | String   | e.g. "Rajshahi Himsagar Mango, early harvest"                             |
| `description`                               | String   | Details about farm, quality and packing                                   |
| `image`                                     | String   | Batch image URL                                                           |
| `district`                                  | String   | Where it is grown                                                         |
| `harvestDate`                               | Date     | Expected harvest date; orders close on this date                          |
| `totalKg`                                   | Number   | Total kg offered                                                          |
| `availableKg`                               | Number   | Starts equal to `totalKg`; goes down after each validated payment         |
| `pricePerKg`                                | Number   | Price in BDT                                                              |
| `minOrderKg`                                | Number   | Smallest order allowed, e.g. 5                                            |
| `deliveryCharge`                            | Number   | Flat delivery charge per order in BDT                                     |
| `status`                                    | String   | `'open' \| 'dispatched' \| 'delivered' \| 'cancelled'` (default `'open'`) |
| `operatorName`, `operatorEmail`, `farmName` | String   | Copied from the logged-in operator                                        |
| `createdAt`                                 | Date     | Creation time                                                             |

## `orders` field spec (`src/modules/order/order.model.ts`)

| Field                                               | Type     | Description                                                                                                |
| --------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `_id`                                               | ObjectId | Auto generated                                                                                             |
| `batchId`                                           | ObjectId | Reference to `batches`                                                                                     |
| `batchTitle`, `cropName`, `image`, `harvestDate`    | Mixed    | Copied from the batch                                                                                      |
| `operatorEmail`, `farmName`                         | String   | Copied from the batch                                                                                      |
| `buyerName`, `buyerEmail`                           | String   | From the logged-in user                                                                                    |
| `buyerPhone`, `deliveryAddress`, `deliveryDistrict` | String   | From the order form                                                                                        |
| `quantityKg`                                        | Number   | Kg ordered                                                                                                 |
| `pricePerKg`, `deliveryCharge`                      | Number   | Copied from the batch at order time                                                                        |
| `totalAmount`                                       | Number   | `quantityKg x pricePerKg + deliveryCharge`, calculated on the server                                       |
| `status`                                            | String   | `'pending' \| 'confirmed' \| 'dispatched' \| 'delivered' \| 'failed' \| 'cancelled'` (default `'pending'`) |
| `paymentStatus`                                     | String   | `'unpaid' \| 'paid' \| 'refund_pending'` (default `'unpaid'`)                                              |
| `tranId`                                            | String   | Unique transaction ID sent to SSLCommerz                                                                   |
| `createdAt`                                         | Date     | Order time                                                                                                 |

## `payments` field spec (`src/modules/payment/payment.model.ts`)

| Field                                     | Type     | Description                                              |
| ----------------------------------------- | -------- | -------------------------------------------------------- |
| `_id`                                     | ObjectId | Auto generated                                           |
| `orderId`, `batchId`                      | ObjectId | The paid order and its batch                             |
| `tranId`                                  | String   | Same as the order's `tranId`                             |
| `valId`                                   | String   | SSLCommerz validation ID (valid payments only)           |
| `amount`                                  | Number   | Amount in BDT                                            |
| `currency`                                | String   | `'BDT'`                                                  |
| `status`                                  | String   | `'VALID' \| 'FAILED' \| 'CANCELLED'`                     |
| `cardType`                                | String   | Payment method returned by SSLCommerz (e.g. bKash, VISA) |
| `buyerEmail`, `operatorEmail`, `cropName` | String   | Copied for history and analytics                         |
| `createdAt`                               | Date     | Transaction time                                         |

## AI module (decision, Phase 5)

The `/api/ai` feature must call Google Gemini directly and return the result **without persisting it**. `src/modules/ai/ai.model.ts` currently defines an `aiinsights` collection — this is a sixth collection and will be removed in Phase 5 to keep exactly the five business collections above.
