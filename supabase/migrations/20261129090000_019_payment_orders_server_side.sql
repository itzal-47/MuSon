-- Pedido de pagamento: plano enviado pelo cliente; identidade, preço e estado são determinados no servidor.
-- Valores iniciais da migration 013: CONFIRMAR com o responsável antes de aplicar em produção.
-- Pré-verificação antes de qualquer DDL/DML: resolver duplicados pendentes manualmente e voltar a executar.
DO $$
BEGIN
  IF to_regclass('public.payment_orders') IS NULL THEN
    RAISE EXCEPTION 'Pré-requisito em falta: public.payment_orders não existe; confirmar migrations anteriores.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.payment_orders
    WHERE estado = 'pendente'
    GROUP BY user_id, plano_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Existem pedidos pendentes duplicados por utilizador/plano. Rever e resolver antes de aplicar 019.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  preco_kz numeric NOT NULL,
  duracao_dias integer NOT NULL,
  ativo boolean NOT NULL DEFAULT true,
  posicao integer NOT NULL DEFAULT 0,
  criado_em timestamptz DEFAULT now()
);
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public_read_active_plans" ON public.subscription_plans;
CREATE POLICY "public_read_active_plans" ON public.subscription_plans FOR SELECT TO anon, authenticated
  USING (ativo = true OR public.is_admin((SELECT auth.uid())));
DROP POLICY IF EXISTS "admin_insert_plans" ON public.subscription_plans;
CREATE POLICY "admin_insert_plans" ON public.subscription_plans FOR INSERT TO authenticated
  WITH CHECK (public.is_admin((SELECT auth.uid())));
DROP POLICY IF EXISTS "admin_update_plans" ON public.subscription_plans;
CREATE POLICY "admin_update_plans" ON public.subscription_plans FOR UPDATE TO authenticated
  USING (public.is_admin((SELECT auth.uid()))) WITH CHECK (public.is_admin((SELECT auth.uid())));
DROP POLICY IF EXISTS "admin_delete_plans" ON public.subscription_plans;
CREATE POLICY "admin_delete_plans" ON public.subscription_plans FOR DELETE TO authenticated
  USING (public.is_admin((SELECT auth.uid())));

-- Se for uma instalação sem planos, estes valores replicam o código da migration 013.
-- CONFIRMAR os três preços e a duração antes de aplicação numa base de produção.
INSERT INTO public.subscription_plans (nome, preco_kz, duracao_dias, posicao)
SELECT v.nome, v.preco_kz, v.duracao_dias, v.posicao
FROM (VALUES
  ('1 mês', 1500::numeric, 30, 0),
  ('3 meses', 4000::numeric, 90, 1),
  ('1 ano', 14000::numeric, 365, 2)
) AS v(nome, preco_kz, duracao_dias, posicao)
WHERE NOT EXISTS (SELECT 1 FROM public.subscription_plans);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_orders_one_pending_user_plan
  ON public.payment_orders (user_id, plano_id)
  WHERE estado = 'pendente';

CREATE OR REPLACE FUNCTION public.prepare_payment_order()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_price numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário iniciar sessão para criar um pedido.' USING ERRCODE = '42501';
  END IF;
  SELECT sp.preco_kz INTO v_price
  FROM public.subscription_plans sp
  WHERE sp.id = NEW.plano_id AND sp.ativo = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este plano não está disponível.' USING ERRCODE = '23503';
  END IF;
  NEW.user_id := auth.uid();
  NEW.valor_kz := v_price;
  NEW.estado := 'pendente';
  NEW.pago_em := NULL;
  NEW.confirmado_por := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prepare_payment_order ON public.payment_orders;
CREATE TRIGGER trg_prepare_payment_order
  BEFORE INSERT ON public.payment_orders
  FOR EACH ROW EXECUTE FUNCTION public.prepare_payment_order();

DROP POLICY IF EXISTS "insert_own_order" ON public.payment_orders;
CREATE POLICY "insert_own_order" ON public.payment_orders FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "read_own_or_admin_orders" ON public.payment_orders;
CREATE POLICY "read_own_or_admin_orders" ON public.payment_orders FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));

-- Estados continuam alteráveis apenas pelas RPC administrativas existentes.
REVOKE UPDATE, DELETE ON public.payment_orders FROM PUBLIC, anon, authenticated;
