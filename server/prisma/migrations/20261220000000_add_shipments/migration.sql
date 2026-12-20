-- Envíos por agencia: empresas de cargo guardadas, envíos pendientes y
-- entregados recientes. Tablas nuevas; no modifica datos existentes.
CREATE TYPE "ShipmentStatus" AS ENUM ('PENDING', 'DELIVERED');

CREATE TABLE "courier_companies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "courier_companies_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "courier_companies_name_key" ON "courier_companies"("name");

CREATE TABLE "shipments" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "companyName" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "agencyAddress" TEXT,
    "code" TEXT NOT NULL,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "shipments_code_key" ON "shipments"("code");
CREATE INDEX "shipments_status_deliveredAt_idx" ON "shipments"("status", "deliveredAt");
CREATE INDEX "shipments_companyId_idx" ON "shipments"("companyId");
CREATE INDEX "shipments_createdAt_idx" ON "shipments"("createdAt");

ALTER TABLE "shipments"
    ADD CONSTRAINT "shipments_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "courier_companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "shipments"
    ADD CONSTRAINT "shipments_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
