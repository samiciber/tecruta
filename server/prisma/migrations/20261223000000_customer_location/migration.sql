-- Ubicación del cliente (departamento, provincia y distrito) para reutilizarla en ventas y envíos.
ALTER TABLE "customers" ADD COLUMN "department" TEXT;
ALTER TABLE "customers" ADD COLUMN "province" TEXT;
ALTER TABLE "customers" ADD COLUMN "district" TEXT;
