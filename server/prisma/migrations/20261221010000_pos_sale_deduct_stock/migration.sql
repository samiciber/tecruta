-- Permite registrar ventas reales para control y reportes sin modificar stock.
-- Las ventas existentes conservan el comportamiento anterior (descontar stock).
ALTER TABLE "pos_sales" ADD COLUMN "deductStock" BOOLEAN NOT NULL DEFAULT true;

-- Una venta marcada sin descuento de stock no exige asiento POS_SALE,
-- pero conserva todas las validaciones de pagos, reembolsos y totales.
CREATE OR REPLACE FUNCTION pos_check_sale() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sale_id text; sale_row pos_sales%ROWTYPE; line pos_sale_items%ROWTYPE;
  pay pos_payments%ROWTYPE; refund pos_refunds%ROWTYPE; total_lines numeric; returned_quantity integer;
BEGIN
  IF TG_TABLE_NAME = 'pos_sales' THEN sale_id := NEW.id;
  ELSIF TG_TABLE_NAME = 'pos_refund_items' THEN SELECT "saleId" INTO sale_id FROM pos_refunds WHERE id = NEW."refundId";
  ELSE sale_id := NEW."saleId"; END IF;
  SELECT * INTO sale_row FROM pos_sales WHERE id = sale_id;
  SELECT coalesce(sum("lineTotal"),0) INTO total_lines FROM pos_sale_items WHERE "saleId" = sale_id;
  IF total_lines <> sale_row.total THEN RAISE EXCEPTION 'Total de líneas inconsistente'; END IF;
  IF sale_row."confirmedAt" IS NULL AND
    (EXISTS(SELECT 1 FROM pos_payments WHERE "saleId"=sale_id AND status='CONFIRMED') OR EXISTS(SELECT 1 FROM pos_refunds WHERE "saleId"=sale_id)) THEN RAISE EXCEPTION 'Pendiente con cobros o reembolsos confirmados'; END IF;
  IF sale_row."confirmedAt" IS NOT NULL THEN
    IF sale_row.total <> (SELECT coalesce(sum(amount),0) FROM pos_payments WHERE "saleId"=sale_id AND status='CONFIRMED') THEN RAISE EXCEPTION 'Pagos no conciliados'; END IF;
    FOR line IN SELECT * FROM pos_sale_items WHERE "saleId"=sale_id LOOP
      IF sale_row."orderId" IS NULL AND sale_row."deductStock" AND NOT EXISTS (SELECT 1 FROM inventory_movements WHERE "sourceKey"='pos-sale:'||sale_id||':'||line."productId" AND quantity=line.quantity AND direction='OUT' AND status='CONFIRMED') THEN RAISE EXCEPTION 'Venta sin asiento de stock'; END IF;
      SELECT coalesce(sum(quantity),0) INTO returned_quantity FROM pos_refund_items WHERE "saleItemId"=line.id;
      IF returned_quantity > line.quantity OR (sale_row.status IN ('RETURNED','VOIDED') AND returned_quantity <> line.quantity) THEN RAISE EXCEPTION 'Unidades devueltas inconsistentes'; END IF;
    END LOOP;
    FOR pay IN SELECT * FROM pos_payments WHERE "saleId"=sale_id AND status='CONFIRMED' LOOP
      IF pay.method='cashOnDelivery' AND NOT EXISTS(SELECT 1 FROM cash_entries WHERE "sourceKey"='pos-payment:'||pay.id AND amount=pay.amount AND "sessionId"=pay."sessionId") THEN RAISE EXCEPTION 'Cobro sin asiento de efectivo'; END IF;
      IF pay.method<>'cashOnDelivery' AND EXISTS (SELECT 1 FROM cash_entries WHERE "sourceKey"='pos-payment:'||pay.id) THEN RAISE EXCEPTION 'Un pago digital no puede ingresar efectivo'; END IF;
    END LOOP;
  END IF;
  FOR refund IN SELECT * FROM pos_refunds WHERE "saleId"=sale_id LOOP
    IF refund.amount <> (SELECT coalesce(sum(amount),0) FROM pos_refund_items WHERE "refundId"=refund.id) THEN RAISE EXCEPTION 'Reembolso inconsistente'; END IF;
    IF refund.method='cashOnDelivery' AND refund.amount>0 AND NOT EXISTS(SELECT 1 FROM cash_entries WHERE "sourceKey"='pos-refund:'||refund.id AND amount=-refund.amount AND "sessionId"=refund."sessionId") THEN RAISE EXCEPTION 'Devolución sin asiento de efectivo'; END IF;
    IF refund.method<>'cashOnDelivery' AND EXISTS (SELECT 1 FROM cash_entries WHERE "sourceKey"='pos-refund:'||refund.id) THEN RAISE EXCEPTION 'Un reembolso digital no puede retirar efectivo'; END IF;
  END LOOP;
  IF (SELECT coalesce(sum(amount),0) FROM pos_refunds WHERE "saleId"=sale_id) > sale_row.total THEN RAISE EXCEPTION 'Reembolso mayor que venta'; END IF;
  RETURN NULL;
END $$;
