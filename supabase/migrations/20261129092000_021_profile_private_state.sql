-- profiles mantém relações públicas compatíveis com o PostgREST. Colunas de moderação e Premium
-- ficam fora das permissões de leitura e só são devolvidas ao próprio via RPC estreita.
REVOKE SELECT ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE SELECT (premium_until, suspenso, suspenso_motivo, suspenso_em)
  ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, username, display_name, avatar_url, tipo_perfil, provincia, bio, verificado)
  ON TABLE public.profiles TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_profile_private_state()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT jsonb_build_object(
    'premium_until', p.premium_until,
    'suspenso', COALESCE(p.suspenso, false),
    'suspenso_motivo', p.suspenso_motivo,
    'suspenso_em', p.suspenso_em
  )
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid())
$$;
REVOKE ALL ON FUNCTION public.get_my_profile_private_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_profile_private_state() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_signup_dates(p_since timestamptz)
RETURNS TABLE (criado_em timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NOT public.is_admin((SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Apenas administradores podem consultar estas métricas.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.criado_em FROM public.profiles p WHERE p.criado_em >= p_since;
END;
$$;
REVOKE ALL ON FUNCTION public.get_admin_signup_dates(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_signup_dates(timestamptz) TO authenticated;

-- Mantém o tipo de perfil escolhido no onboarding: utilizadores não podem auto-promover-se depois.
CREATE OR REPLACE FUNCTION public.protect_admin_only_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NOT public.is_admin((SELECT auth.uid())) THEN
    NEW.verificado := OLD.verificado;
    NEW.premium_until := OLD.premium_until;
    NEW.suspenso := OLD.suspenso;
    NEW.suspenso_motivo := OLD.suspenso_motivo;
    NEW.suspenso_em := OLD.suspenso_em;
    NEW.tipo_perfil := OLD.tipo_perfil;
  END IF;
  RETURN NEW;
END;
$$;
