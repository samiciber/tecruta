-- Registro de clientes por DNI/documento. Los envíos y ventas lo referencian.
CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "document" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customers_document_key" ON "customers"("document");

ALTER TABLE "pos_sales" ADD COLUMN "customerId" TEXT;
CREATE INDEX "pos_sales_customerId_idx" ON "pos_sales"("customerId");
ALTER TABLE "pos_sales"
    ADD CONSTRAINT "pos_sales_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "shipments" ADD COLUMN "customerId" TEXT;
CREATE INDEX "shipments_customerId_idx" ON "shipments"("customerId");
ALTER TABLE "shipments"
    ADD CONSTRAINT "shipments_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
