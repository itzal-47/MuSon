-- Reverte 019. A unicidade é removida antes de restaurar a policy antiga.
DROP TRIGGER IF EXISTS trg_prepare_payment_order ON public.payment_orders;
DROP FUNCTION IF EXISTS public.prepare_payment_order();
DROP INDEX IF EXISTS public.uq_payment_orders_one_pending_user_plan;

DROP POLICY IF EXISTS "insert_own_order" ON public.payment_orders;
CREATE POLICY "insert_own_order" ON public.payment_orders FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "read_own_or_admin_orders" ON public.payment_orders;
CREATE POLICY "read_own_or_admin_orders" ON public.payment_orders FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
GRANT UPDATE, DELETE ON public.payment_orders TO authenticated;
