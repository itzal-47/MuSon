-- A elegibilidade é verificada na linha atual de profiles; admins podem editar/remover qualquer faixa.
DROP POLICY IF EXISTS "insert_own_track" ON public.tracks;
CREATE POLICY "insert_own_track" ON public.tracks FOR INSERT TO authenticated
  WITH CHECK (
    artist_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.tipo_perfil IN ('artista'::public.tipo_perfil_enum, 'produtor'::public.tipo_perfil_enum)
    )
  );

DROP POLICY IF EXISTS "update_own_track" ON public.tracks;
CREATE POLICY "update_own_track" ON public.tracks FOR UPDATE TO authenticated
  USING (artist_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())))
  WITH CHECK (artist_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));
DROP POLICY IF EXISTS "delete_own_track" ON public.tracks;
CREATE POLICY "delete_own_track" ON public.tracks FOR DELETE TO authenticated
  USING (artist_id = (SELECT auth.uid()) OR public.is_admin((SELECT auth.uid())));
