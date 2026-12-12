DO $migration$
DECLARE f record; identity_arg text; body text;
BEGIN
 FOR f IN SELECT p.oid,p.proname,p.prosrc,pg_get_function_identity_arguments(p.oid) args FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('has_role','has_space_role','is_space_member','is_dm_participant','is_dm_participant_any','message_visible','can_post_to_channel') LOOP
 identity_arg := CASE WHEN f.proname='has_role' THEN '_user_id' ELSE '_user' END;
 body := regexp_replace(btrim(f.prosrc), ';\s*$', '');
 EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $guard$ BEGIN IF NOT ((auth.uid() IS NOT NULL AND %s=auth.uid()) OR auth.role()=''service_role'' OR (auth.uid() IS NULL AND coalesce(current_setting(''role'',true),'''') NOT IN (''authenticated'',''anon''))) THEN RETURN false; END IF; %s RETURN (%s); END $guard$', f.proname,f.args,identity_arg, CASE WHEN f.proname IN ('has_role','message_visible') THEN format('IF EXISTS(SELECT 1 FROM public.site_bans WHERE user_id=%s) THEN RETURN false; END IF;',identity_arg) ELSE '' END,body);
 END LOOP;
END $migration$;

ALTER POLICY events_update ON public.events USING (public.is_space_member(space_id,auth.uid()) AND (created_by=auth.uid() OR public.has_space_role(space_id,auth.uid(),'manager'))) WITH CHECK (public.is_space_member(space_id,auth.uid()) AND (created_by=auth.uid() OR public.has_space_role(space_id,auth.uid(),'manager')));
ALTER POLICY events_delete ON public.events USING (public.is_space_member(space_id,auth.uid()) AND (created_by=auth.uid() OR public.has_space_role(space_id,auth.uid(),'manager')));

CREATE OR REPLACE FUNCTION public.guard_site_owner_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id AND auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'The protected site owner cannot be changed here'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_site_owner_identity() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_site_owner_identity BEFORE UPDATE ON public.site_settings FOR EACH ROW EXECUTE FUNCTION public.guard_site_owner_identity();

CREATE OR REPLACE FUNCTION public.join_space_code_checked(_code text,_user uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE target uuid; invitation public.invites; member public.space_members;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Not allowed'; END IF;
 IF EXISTS(SELECT 1 FROM public.site_bans WHERE user_id=_user) THEN RAISE EXCEPTION 'Joining is unavailable'; END IF;
 SELECT space_id INTO target FROM public.space_join_codes WHERE join_code=btrim(_code);
 IF target IS NULL THEN
  SELECT * INTO invitation FROM public.invites WHERE code=btrim(_code) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid code'; END IF;
  target:=invitation.space_id;
 END IF;
 PERFORM 1 FROM public.spaces WHERE id=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid code'; END IF;
 SELECT * INTO member FROM public.space_members WHERE space_id=target AND user_id=_user FOR UPDATE;
 IF FOUND THEN
  IF member.banned THEN RAISE EXCEPTION 'You are banned from this space'; END IF;
  RETURN target;
 END IF;
 IF invitation.code IS NOT NULL THEN
  IF invitation.expires_at IS NOT NULL AND invitation.expires_at<=now() THEN RAISE EXCEPTION 'Invite expired'; END IF;
  IF invitation.max_uses IS NOT NULL AND coalesce(invitation.uses,0)>=invitation.max_uses THEN RAISE EXCEPTION 'Invite exhausted'; END IF;
 END IF;
 INSERT INTO public.space_members(space_id,user_id,role) VALUES(target,_user,'member');
 IF invitation.code IS NOT NULL THEN UPDATE public.invites SET uses=coalesce(uses,0)+1 WHERE code=invitation.code; END IF;
 RETURN target;
END $$;
REVOKE ALL ON FUNCTION public.join_space_code_checked(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.join_space_code_checked(text,uuid) TO service_role;