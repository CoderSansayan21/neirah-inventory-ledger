CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE "UserRole" AS ENUM ('STAFF', 'MANAGER', 'VIEWER');
CREATE TYPE "MovementAction" AS ENUM ('OPENING', 'RECEIVE', 'ISSUE', 'TRANSFER', 'ADJUST', 'REVERSAL');

CREATE TABLE "users" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" "UserRole" NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

CREATE TABLE "products" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sku" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "products_sku_not_blank" CHECK (length(btrim("sku")) > 0),
  CONSTRAINT "products_name_not_blank" CHECK (length(btrim("name")) > 0),
  CONSTRAINT "products_unit_not_blank" CHECK (length(btrim("unit")) > 0)
);
CREATE UNIQUE INDEX "products_sku_key" ON "products"("sku");

CREATE TABLE "warehouses" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warehouses_code_not_blank" CHECK (length(btrim("code")) > 0),
  CONSTRAINT "warehouses_name_not_blank" CHECK (length(btrim("name")) > 0)
);
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

CREATE TABLE "stock_balances" (
  "warehouseId" UUID NOT NULL,
  "productId" UUID NOT NULL,
  "quantity" INTEGER NOT NULL,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("warehouseId", "productId"),
  CONSTRAINT "stock_balances_quantity_nonnegative" CHECK ("quantity" >= 0),
  CONSTRAINT "stock_balances_warehouse_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "stock_balances_product_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "stock_balances_productId_warehouseId_idx" ON "stock_balances"("productId", "warehouseId");

CREATE TABLE "movements" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "action" "MovementAction" NOT NULL,
  "actorId" UUID NOT NULL,
  "requestId" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "reversalOfId" UUID,
  "responseSnapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "movements_requestId_key" UNIQUE ("requestId"),
  CONSTRAINT "movements_reversalOfId_key" UNIQUE ("reversalOfId"),
  CONSTRAINT "movements_reference_not_blank" CHECK (length(btrim("reference")) > 0),
  CONSTRAINT "movements_reason_not_blank" CHECK (length(btrim("reason")) > 0),
  CONSTRAINT "movements_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "movements_reversalOf_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "movements_reversal_shape" CHECK (("action" = 'REVERSAL' AND "reversalOfId" IS NOT NULL) OR ("action" <> 'REVERSAL' AND "reversalOfId" IS NULL))
);
CREATE INDEX "movements_createdAt_id_idx" ON "movements"("createdAt" DESC, "id" DESC);
CREATE INDEX "movements_actorId_createdAt_idx" ON "movements"("actorId", "createdAt" DESC);

CREATE TABLE "movement_lines" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "movementId" UUID NOT NULL,
  "productId" UUID NOT NULL,
  "warehouseId" UUID NOT NULL,
  "signedQuantity" INTEGER NOT NULL,
  "balanceAfter" INTEGER NOT NULL,
  CONSTRAINT "movement_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "movement_lines_movement_warehouse_product_key" UNIQUE ("movementId", "warehouseId", "productId"),
  CONSTRAINT "movement_lines_signedQuantity_nonzero" CHECK ("signedQuantity" <> 0),
  CONSTRAINT "movement_lines_balanceAfter_nonnegative" CHECK ("balanceAfter" >= 0),
  CONSTRAINT "movement_lines_movement_fkey" FOREIGN KEY ("movementId") REFERENCES "movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "movement_lines_product_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "movement_lines_warehouse_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "movement_lines_productId_warehouseId_movementId_idx" ON "movement_lines"("productId", "warehouseId", "movementId");
CREATE INDEX "movement_lines_warehouseId_productId_idx" ON "movement_lines"("warehouseId", "productId");

CREATE OR REPLACE FUNCTION reject_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ledger rows are append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER movements_append_only
BEFORE UPDATE OR DELETE ON "movements"
FOR EACH ROW EXECUTE FUNCTION reject_ledger_mutation();

CREATE TRIGGER movement_lines_append_only
BEFORE UPDATE OR DELETE ON "movement_lines"
FOR EACH ROW EXECUTE FUNCTION reject_ledger_mutation();

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."updatedAt" = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER products_set_updated_at
BEFORE UPDATE ON "products"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER stock_balances_set_updated_at
BEFORE UPDATE ON "stock_balances"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
