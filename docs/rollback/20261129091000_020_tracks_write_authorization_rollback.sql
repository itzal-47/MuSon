DROP POLICY IF EXISTS "insert_own_track" ON public.tracks;
CREATE POLICY "insert_own_track" ON public.tracks FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = artist_id);
DROP POLICY IF EXISTS "update_own_track" ON public.tracks;
CREATE POLICY "update_own_track" ON public.tracks FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = artist_id) WITH CHECK ((SELECT auth.uid()) = artist_id);
DROP POLICY IF EXISTS "delete_own_track" ON public.tracks;
CREATE POLICY "delete_own_track" ON public.tracks FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = artist_id);
