DROP POLICY IF EXISTS "anyone read retention" ON public.retention_settings;
CREATE POLICY "signed in read retention" ON public.retention_settings FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "settings_read" ON public.site_settings;
CREATE POLICY "settings_read" ON public.site_settings FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "profiles_read" ON public.profiles;
CREATE POLICY "profiles_read" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "site_q_read_all" ON public.site_questions;
CREATE POLICY "site_q_read_all" ON public.site_questions FOR SELECT TO anon, authenticated
  USING (NOT EXISTS (SELECT 1 FROM public.site_bans b WHERE b.user_id = site_questions.author_id));
DROP POLICY IF EXISTS "site_a_read_all" ON public.site_answers;
CREATE POLICY "site_a_read_all" ON public.site_answers FOR SELECT TO anon, authenticated
  USING (NOT EXISTS (SELECT 1 FROM public.site_bans b WHERE b.user_id = site_answers.author_id));