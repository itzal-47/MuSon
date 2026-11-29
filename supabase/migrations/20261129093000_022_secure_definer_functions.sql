-- Corrige toda a superfície SECURITY DEFINER existente sem alterar corpos/triggers.
-- public é mantido no search_path fixo porque os corpos históricos usam nomes qualificados implicitamente;
-- CREATE é removido de roles cliente para impedir objectos de sombra nesse schema.
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_admin(check_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, auth, public, pg_temp
AS $$
  SELECT COALESCE(check_user_id = (SELECT auth.uid()), false)
     AND EXISTS (SELECT 1 FROM public.admins a WHERE a.user_id = check_user_id)
$$;

DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, auth, public, pg_temp', f.signature);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.signature);
  END LOOP;
END $$;

-- is_admin é chamado por policies acessíveis a anon e authenticated; só permite consultar o próprio UID.
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO anon, authenticated;

-- RPC administrativas existentes. Cada função valida internamente public.is_admin(auth.uid()).
GRANT EXECUTE ON FUNCTION public.grant_premium(uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_premium(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.suspend_user(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unsuspend_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_track(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_comment(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_playlist(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_search_users(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_verification_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_verification_request(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_payment_order(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_payment_order(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_profile_private_state() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_signup_dates(timestamptz) TO authenticated;
