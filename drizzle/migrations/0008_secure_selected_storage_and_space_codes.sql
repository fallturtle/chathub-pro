ALTER TABLE public.attachments ADD COLUMN storage_path text;
UPDATE public.attachments SET storage_path=substring(url from '/storage/v1/object/public/attachments/(.+)$') WHERE url LIKE '%/storage/v1/object/public/attachments/%';
CREATE INDEX attachments_storage_path_idx ON public.attachments(storage_path);
ALTER POLICY att_read ON storage.objects TO authenticated USING (bucket_id='attachments' AND auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.attachments a JOIN public.messages m ON m.id=a.message_id WHERE a.storage_path=storage.objects.name AND public.message_visible(m,auth.uid())));
ALTER POLICY av_read ON storage.objects TO authenticated USING (bucket_id='avatars' AND (storage.foldername(name))[1]=auth.uid()::text);
ALTER POLICY sp_read ON storage.objects TO authenticated USING (bucket_id='spaces' AND auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.spaces s WHERE s.id::text=(storage.foldername(storage.objects.name))[1] AND (s.visibility='public' OR public.is_space_member(s.id,auth.uid()))));
DO $$ DECLARE definition text; BEGIN SELECT pg_get_functiondef('public.bootstrap_space()'::regprocedure) INTO definition; definition:=replace(definition,'substr(md5(random()::text), 1, 8)','encode(extensions.gen_random_bytes(24), ''hex'')'); EXECUTE definition; END $$;
UPDATE public.space_join_codes SET join_code=encode(extensions.gen_random_bytes(24),'hex') WHERE length(join_code)<48;
ALTER TABLE public.space_join_codes ADD CONSTRAINT space_join_code_entropy CHECK(length(join_code)>=48);