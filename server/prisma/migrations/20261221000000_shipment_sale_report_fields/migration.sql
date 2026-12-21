-- Vincula el envío con la venta POS y guarda ubigeo para el reporte de ventas.
-- Columnas nuevas opcionales; no modifica ni elimina datos existentes.
ALTER TABLE "shipments"
    ADD COLUMN "saleId" TEXT,
    ADD COLUMN "department" TEXT,
    ADD COLUMN "province" TEXT,
    ADD COLUMN "district" TEXT;

CREATE UNIQUE INDEX "shipments_saleId_key" ON "shipments"("saleId");

ALTER TABLE "shipments"
    ADD CONSTRAINT "shipments_saleId_fkey"
    FOREIGN KEY ("saleId") REFERENCES "pos_sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;
