-- Reversão para os grants historicamente explícitos e o comportamento padrão anterior.
-- Isto restaura a superfície anterior, inclusive EXECUTE público padrão; usar só para rollback consciente.
GRANT CREATE ON SCHEMA public TO PUBLIC, anon, authenticated;
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
  LOOP
    EXECUTE format('ALTER FUNCTION %s RESET search_path', f.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC', f.signature);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO anon, authenticated;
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
