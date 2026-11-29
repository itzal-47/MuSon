-- Repõe o acesso anterior e remove o endpoint privado.
DROP FUNCTION IF EXISTS public.get_my_profile_private_state();
DROP FUNCTION IF EXISTS public.get_admin_signup_dates(timestamptz);
GRANT SELECT ON TABLE public.profiles TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.protect_admin_only_profile_columns()
RETURNS trigger AS $$
BEGIN
  IF NOT is_admin(auth.uid()) THEN
    NEW.verificado := OLD.verificado;
    NEW.premium_until := OLD.premium_until;
    NEW.suspenso := OLD.suspenso;
    NEW.suspenso_motivo := OLD.suspenso_motivo;
    NEW.suspenso_em := OLD.suspenso_em;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
