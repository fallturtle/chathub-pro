ALTER POLICY "signed in read retention" ON public.retention_settings TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')));
DROP POLICY "settings_read" ON public.site_settings;

ALTER POLICY "profiles_read" ON public.profiles TO authenticated USING (
  id = (select auth.uid())
  OR (select public.has_role((select auth.uid()), 'admin'))
  OR id IN (
    SELECT member.user_id FROM public.space_members member
    WHERE member.space_id IN (
      SELECT mine.space_id FROM public.space_members mine
      WHERE mine.user_id = (select auth.uid()) AND NOT mine.banned
    )
  )
  OR id IN (
    SELECT participant.user_id FROM public.dm_participants participant
    WHERE participant.thread_id IN (
      SELECT mine.thread_id FROM public.dm_participants mine
      WHERE mine.user_id = (select auth.uid())
    )
  )
  OR id IN (SELECT question.author_id FROM public.site_questions question)
  OR id IN (SELECT answer.author_id FROM public.site_answers answer)
);

CREATE OR REPLACE FUNCTION public.search_member_directory(query_text text)
RETURNS TABLE (id uuid, username text, display_name text, avatar_color text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT profile.id, profile.username, profile.display_name, profile.avatar_color, profile.avatar_url
  FROM public.profiles profile
  WHERE (select auth.uid()) IS NOT NULL
    AND char_length(btrim(query_text)) BETWEEN 2 AND 32
    AND profile.id <> (select auth.uid())
    AND strpos(lower(profile.username), lower(btrim(query_text))) > 0
    AND NOT EXISTS (SELECT 1 FROM public.site_bans ban WHERE ban.user_id = (select auth.uid()))
    AND NOT EXISTS (SELECT 1 FROM public.site_bans ban WHERE ban.user_id = profile.id)
  ORDER BY lower(profile.username), profile.id
  LIMIT 10;
$$;
REVOKE ALL ON FUNCTION public.search_member_directory(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_member_directory(text) TO authenticated, service_role;