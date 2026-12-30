-- Inventory: stock history (every stock change is a movement), money columns as
-- NUMERIC(15,2), supplier checks, low-stock link to the right business, and the
-- idea's starter stock list copied into the business on "Start this business".
-- Safe to re-run.

-- ---------- 1. inventory_items: wider types, new columns, checks ----------
-- The low-stock trigger names these columns, so it is dropped while they change.
DROP TRIGGER IF EXISTS trg_inventory_notify ON public.inventory_items;

ALTER TABLE public.inventory_items
  ALTER COLUMN unit_cost         TYPE NUMERIC(15,2),
  ALTER COLUMN selling_price     TYPE NUMERIC(15,2),
  ALTER COLUMN quantity_in_stock TYPE NUMERIC(14,3),
  ALTER COLUMN reorder_point     TYPE NUMERIC(14,3);

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS category         TEXT,
  ADD COLUMN IF NOT EXISTS planned_quantity NUMERIC(14,3),
  ADD COLUMN IF NOT EXISTS source_idea_id   UUID REFERENCES public.business_ideas(id) ON DELETE SET NULL;

DO $$ BEGIN
  ALTER TABLE public.inventory_items ADD CONSTRAINT inventory_items_values_check CHECK (
    quantity_in_stock >= 0 AND reorder_point >= 0 AND unit_cost >= 0 AND selling_price >= 0
    AND (planned_quantity IS NULL OR planned_quantity >= 0)
    AND char_length(btrim(name)) BETWEEN 1 AND 150
    AND char_length(unit) BETWEEN 1 AND 40
    AND (category IS NULL OR char_length(category) <= 100)
    AND (sku IS NULL OR char_length(sku) <= 60)
    AND (description IS NULL OR char_length(description) <= 500));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_inventory_source_idea ON public.inventory_items(source_idea_id) WHERE source_idea_id IS NOT NULL;

-- Stock amounts change only through record_stock_movement(), so the history is complete.
REVOKE INSERT, UPDATE ON public.inventory_items FROM anon, authenticated;
GRANT INSERT (business_id, name, sku, description, unit, unit_cost, selling_price, quantity_in_stock,
              reorder_point, supplier_id, is_active, category)
  ON public.inventory_items TO authenticated;
GRANT UPDATE (name, sku, description, unit, unit_cost, selling_price, reorder_point, supplier_id,
              is_active, category, updated_at)
  ON public.inventory_items TO authenticated;

-- A supplier must belong to the same business
CREATE OR REPLACE FUNCTION public.inventory_check_supplier()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.supplier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.suppliers WHERE id = NEW.supplier_id AND business_id = NEW.business_id
  ) THEN
    RAISE EXCEPTION 'Choose a supplier from this business' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_inventory_check_supplier ON public.inventory_items;
CREATE TRIGGER trg_inventory_check_supplier BEFORE INSERT OR UPDATE OF supplier_id, business_id ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_check_supplier();

DO $$ BEGIN
  ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_values_check CHECK (
    char_length(btrim(name)) BETWEEN 1 AND 150
    AND (phone IS NULL OR char_length(phone) <= 30)
    AND (email IS NULL OR char_length(email) <= 200)
    AND (address IS NULL OR char_length(address) <= 300)
    AND (notes IS NULL OR char_length(notes) <= 500));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------- 2. Stock movements (history; read-only for users) ----------
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID          NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  item_id        UUID          NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  kind           TEXT          NOT NULL CHECK (kind IN ('start', 'in', 'out', 'count')),
  change         NUMERIC(14,3) NOT NULL,
  quantity_after NUMERIC(14,3) NOT NULL CHECK (quantity_after >= 0),
  unit_cost      NUMERIC(15,2) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  note           TEXT          CHECK (note IS NULL OR char_length(note) <= 300),
  movement_date  DATE          NOT NULL DEFAULT CURRENT_DATE,
  transaction_id UUID          REFERENCES public.transactions(id) ON DELETE SET NULL,
  created_by     UUID          REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_business ON public.stock_movements(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_item ON public.stock_movements(item_id, created_at DESC);

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "stock_movements_read" ON public.stock_movements;
CREATE POLICY "stock_movements_read" ON public.stock_movements
  FOR SELECT USING (public.can_access_business(business_id));
REVOKE INSERT, UPDATE, DELETE ON public.stock_movements FROM anon, authenticated;

-- The first stock of a new item is its "start" movement
CREATE OR REPLACE FUNCTION public.inventory_start_movement()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.quantity_in_stock > 0 THEN
    INSERT INTO public.stock_movements (business_id, item_id, kind, change, quantity_after, unit_cost, note, created_by)
    VALUES (NEW.business_id, NEW.id, 'start', NEW.quantity_in_stock, NEW.quantity_in_stock,
            NULLIF(NEW.unit_cost, 0), 'Starting stock', auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_inventory_start_movement ON public.inventory_items;
CREATE TRIGGER trg_inventory_start_movement AFTER INSERT ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_start_movement();

-- ---------- 3. Record stock in / out / count ----------
-- in:    bought or received p_quantity (optionally records the money out)
-- out:   sold or used p_quantity (optionally records the money in, p_unit_cost = selling price)
-- count: counted the real amount, p_quantity is the new total
CREATE OR REPLACE FUNCTION public.record_stock_movement(
  p_item UUID, p_kind TEXT, p_quantity NUMERIC, p_unit_cost NUMERIC DEFAULT NULL,
  p_note TEXT DEFAULT NULL, p_date DATE DEFAULT NULL, p_record_money BOOLEAN DEFAULT false
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  it public.inventory_items;
  v_after NUMERIC(14,3);
  v_qty NUMERIC(14,3) := round(p_quantity, 3);
  v_date DATE := COALESCE(p_date, CURRENT_DATE);
  v_note TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_tx UUID;
  v_cat UUID;
  v_amount NUMERIC(15,2);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in again' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_kind NOT IN ('in', 'out', 'count') THEN RAISE EXCEPTION 'Unknown stock change' USING ERRCODE = 'check_violation'; END IF;
  IF v_qty IS NULL OR v_qty < 0 OR (p_kind <> 'count' AND v_qty = 0) THEN
    RAISE EXCEPTION 'Enter a quantity more than 0' USING ERRCODE = 'check_violation';
  END IF;
  IF v_qty > 99999999999 THEN RAISE EXCEPTION 'That quantity is too big' USING ERRCODE = 'check_violation'; END IF;
  IF p_unit_cost IS NOT NULL AND (p_unit_cost < 0 OR p_unit_cost > 9999999999999) THEN
    RAISE EXCEPTION 'Enter a price like 1500' USING ERRCODE = 'check_violation';
  END IF;
  IF v_date > CURRENT_DATE + 1 OR v_date < DATE '2000-01-01' THEN
    RAISE EXCEPTION 'Choose a date that is not in the future' USING ERRCODE = 'check_violation';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN v_note := left(v_note, 300); END IF;

  SELECT * INTO it FROM public.inventory_items WHERE id = p_item FOR UPDATE;
  IF it.id IS NULL OR NOT public.can_access_business(it.business_id) THEN
    RAISE EXCEPTION 'Item not found' USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_after := CASE p_kind WHEN 'in' THEN it.quantity_in_stock + v_qty
                         WHEN 'out' THEN it.quantity_in_stock - v_qty
                         ELSE v_qty END;
  IF v_after < 0 THEN
    RAISE EXCEPTION 'Not enough stock: only % % left', trim_scale(it.quantity_in_stock), it.unit USING ERRCODE = 'check_violation';
  END IF;

  -- Money in / out, only when asked and there is a price
  IF p_record_money AND p_kind IN ('in', 'out') AND COALESCE(p_unit_cost, 0) > 0 THEN
    v_amount := round(v_qty * p_unit_cost, 2);
    SELECT id INTO v_cat FROM public.expense_categories
     WHERE business_id = it.business_id
       AND applies_to = CASE p_kind WHEN 'in' THEN 'EXPENSE' ELSE 'INCOME' END
       AND lower(name) = CASE p_kind WHEN 'in' THEN 'stock & supplies' ELSE 'sales' END
     LIMIT 1;
    INSERT INTO public.transactions (business_id, type, category_id, supplier_id, amount, currency, description,
                                     transaction_date, metadata, created_by)
    VALUES (it.business_id, CASE p_kind WHEN 'in' THEN 'EXPENSE' ELSE 'INCOME' END::public.transaction_type, v_cat,
            CASE p_kind WHEN 'in' THEN it.supplier_id END, v_amount, 'RWF',
            left(CASE p_kind WHEN 'in' THEN 'Bought ' ELSE 'Sold ' END || trim_scale(v_qty) || ' ' || it.unit || ' ' || it.name, 300),
            v_date, jsonb_build_object('source', 'inventory', 'item_id', it.id), auth.uid())
    RETURNING id INTO v_tx;
  END IF;

  UPDATE public.inventory_items
     SET quantity_in_stock = v_after,
         unit_cost = CASE WHEN p_kind = 'in' AND COALESCE(p_unit_cost, 0) > 0 THEN p_unit_cost ELSE unit_cost END,
         updated_at = now()
   WHERE id = it.id;

  INSERT INTO public.stock_movements (business_id, item_id, kind, change, quantity_after, unit_cost, note,
                                      movement_date, transaction_id, created_by)
  VALUES (it.business_id, it.id, p_kind, v_after - it.quantity_in_stock, v_after, NULLIF(p_unit_cost, 0), v_note,
          v_date, v_tx, auth.uid());

  RETURN jsonb_build_object('quantity_after', trim_scale(v_after), 'transaction_id', v_tx);
END;
$$;
REVOKE ALL ON FUNCTION public.record_stock_movement(UUID, TEXT, NUMERIC, NUMERIC, TEXT, DATE, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_stock_movement(UUID, TEXT, NUMERIC, NUMERIC, TEXT, DATE, BOOLEAN) TO authenticated;

-- ---------- 4. Low stock: link straight to the business ----------
CREATE OR REPLACE FUNCTION public.inventory_notify()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_owner UUID;
  v_business TEXT;
BEGIN
  IF NEW.is_active AND NEW.reorder_point > 0 AND NEW.quantity_in_stock <= NEW.reorder_point THEN
    SELECT owner_id, name INTO v_owner, v_business FROM public.businesses WHERE id = NEW.business_id;
    PERFORM public.notify(v_owner, 'low_stock',
      jsonb_build_object('item_id', NEW.id, 'item', NEW.name, 'quantity', trim_scale(NEW.quantity_in_stock),
                         'reorder_point', trim_scale(NEW.reorder_point), 'unit', NEW.unit,
                         'business_id', NEW.business_id, 'business', v_business),
      '/dashboard/inventory?business=' || NEW.business_id, 'low_stock:' || NEW.id);
  ELSE
    -- Restocked (or no longer tracked): the next drop gets a new notification
    UPDATE public.notifications SET dedupe_key = NULL WHERE dedupe_key = 'low_stock:' || NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_inventory_notify AFTER INSERT OR UPDATE OF quantity_in_stock, reorder_point, is_active ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_notify();

-- ---------- 5. Copy the idea's starter stock list into its business ----------
-- Items start at 0 in stock with the planned amount kept, so the owner records
-- what they really bought. Runs once per idea and business.
CREATE OR REPLACE FUNCTION public.copy_idea_inventory_to_business(p_idea UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i public.business_ideas;
  v_version UUID;
  v_count INTEGER;
BEGIN
  SELECT * INTO i FROM public.business_ideas WHERE id = p_idea;
  IF i.id IS NULL OR i.business_id IS NULL THEN RETURN 0; END IF;
  IF auth.uid() IS NOT NULL AND (i.user_id <> auth.uid() OR NOT public.can_access_business(i.business_id)) THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_items WHERE business_id = i.business_id AND source_idea_id = i.id) THEN RETURN 0; END IF;

  SELECT s.current_version_id INTO v_version
    FROM public.idea_sections s WHERE s.idea_id = i.id AND s.section_type = 'inventory';
  IF v_version IS NULL THEN RETURN 0; END IF;

  INSERT INTO public.inventory_items (business_id, name, category, unit, unit_cost, quantity_in_stock,
                                      planned_quantity, reorder_point, description, source_idea_id)
  SELECT i.business_id, left(btrim(l.name), 150), NULLIF(left(btrim(COALESCE(l.category, '')), 100), ''),
         COALESCE(NULLIF(left(btrim(COALESCE(l.unit, '')), 40), ''), 'unit'), l.unit_cost, 0,
         NULLIF(round(l.quantity, 3), 0), 0,
         CASE WHEN NULLIF(btrim(COALESCE(l.supplier_hint, '')), '') IS NOT NULL
              THEN left('Where to buy: ' || btrim(l.supplier_hint), 500) END,
         i.id
    FROM public.idea_inventory_lines l
   WHERE l.version_id = v_version AND btrim(l.name) <> ''
   ORDER BY l.sort_order;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.copy_idea_inventory_to_business(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.copy_idea_inventory_to_business(UUID) TO authenticated;

-- Businesses already started from an idea
DO $$ DECLARE r RECORD; BEGIN
  FOR r IN SELECT id FROM public.business_ideas WHERE business_id IS NOT NULL LOOP
    PERFORM public.copy_idea_inventory_to_business(r.id);
  END LOOP;
END $$;
