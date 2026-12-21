-- Datos de contacto del destinatario y marca de envío a provincia.
-- Columnas opcionales; no modifican ni eliminan envíos existentes.
ALTER TABLE "shipments"
    ADD COLUMN "recipientDocument" TEXT,
    ADD COLUMN "recipientPhone" TEXT,
    ADD COLUMN "recipientEmail" TEXT,
    ADD COLUMN "recipientAddress" TEXT,
    ADD COLUMN "isProvince" BOOLEAN;
