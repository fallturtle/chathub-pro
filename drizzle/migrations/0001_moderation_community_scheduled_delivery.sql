CREATE OR REPLACE FUNCTION public.guard_space_member_update() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE actor_role public.space_role;
BEGIN
 IF auth.uid() IS NULL THEN RETURN NEW; END IF;
 SELECT role INTO actor_role FROM public.space_members WHERE space_id=OLD.space_id AND user_id=auth.uid() AND NOT banned;
 IF NEW.space_id IS DISTINCT FROM OLD.space_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN RAISE EXCEPTION 'Cannot move membership'; END IF;
 IF NEW.role IS DISTINCT FROM OLD.role AND actor_role IS DISTINCT FROM 'owner'::public.space_role THEN RAISE EXCEPTION 'Only owners can change roles'; END IF;
 IF NEW.banned IS DISTINCT FROM OLD.banned OR NEW.muted_until IS DISTINCT FROM OLD.muted_until THEN
  IF OLD.user_id=auth.uid() OR actor_role IS NULL OR actor_role='member' OR (actor_role='manager' AND OLD.role<>'member') THEN RAISE EXCEPTION 'You cannot moderate this member'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS atrium_guard_members ON public.space_members;
CREATE TRIGGER atrium_guard_members BEFORE UPDATE ON public.space_members FOR EACH ROW EXECUTE FUNCTION public.guard_space_member_update();

CREATE OR REPLACE FUNCTION public.can_post_to_channel(_channel uuid, _user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.channels c JOIN public.space_members sm ON sm.space_id=c.space_id AND sm.user_id=_user WHERE c.id=_channel AND NOT c.archived AND NOT sm.banned AND (sm.muted_until IS NULL OR sm.muted_until<=now()) AND NOT EXISTS(SELECT 1 FROM public.site_bans b WHERE b.user_id=_user) AND (c.type<>'announcement' OR sm.role IN ('owner','manager')) AND (c.type<>'locked' OR EXISTS(SELECT 1 FROM public.channel_access ca WHERE ca.channel_id=c.id AND ca.user_id=_user)));
$$;
REVOKE ALL ON FUNCTION public.can_post_to_channel(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_post_to_channel(uuid,uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.atrium_validate_post() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE sp record; member_role public.space_role;
BEGIN
 IF NEW.channel_id IS NOT NULL THEN
  IF NOT public.can_post_to_channel(NEW.channel_id,NEW.author_id) THEN RAISE EXCEPTION 'Posting is unavailable: check membership, mute, or channel access'; END IF;
  IF NEW.body ~* '(^|[^a-z0-9_])@(all|here)([^a-z0-9_]|$)' THEN
   SELECT s.* INTO sp FROM public.spaces s JOIN public.channels c ON c.space_id=s.id WHERE c.id=NEW.channel_id;
   SELECT role INTO member_role FROM public.space_members WHERE space_id=sp.id AND user_id=NEW.author_id;
   IF sp.mention_all_policy='owners' AND member_role<>'owner' OR sp.mention_all_policy='managers' AND member_role NOT IN ('owner','manager') THEN RAISE EXCEPTION 'You cannot notify everyone in this space'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER atrium_validate_message BEFORE INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.atrium_validate_post();
CREATE TRIGGER atrium_validate_community BEFORE INSERT ON public.community_posts FOR EACH ROW EXECUTE FUNCTION public.atrium_validate_post();

CREATE TABLE public.community_replies (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),post_id uuid NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,author_id uuid NOT NULL,body text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT,INSERT,UPDATE,DELETE ON public.community_replies TO authenticated;
GRANT ALL ON public.community_replies TO service_role;
ALTER TABLE public.community_replies ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_replies_read ON public.community_replies FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.community_posts p WHERE p.id=post_id));
CREATE POLICY community_replies_insert ON public.community_replies FOR INSERT TO authenticated WITH CHECK(author_id=auth.uid() AND length(trim(body)) BETWEEN 1 AND 10000 AND EXISTS(SELECT 1 FROM public.community_posts p WHERE p.id=post_id AND p.deleted_at IS NULL AND NOT p.locked AND public.can_post_to_channel(p.channel_id,auth.uid())));
CREATE POLICY community_replies_update ON public.community_replies FOR UPDATE TO authenticated USING(author_id=auth.uid()) WITH CHECK(author_id=auth.uid() AND EXISTS(SELECT 1 FROM public.community_posts p WHERE p.id=post_id AND NOT p.locked AND p.deleted_at IS NULL AND public.can_post_to_channel(p.channel_id,auth.uid())));
CREATE POLICY community_replies_delete ON public.community_replies FOR DELETE TO authenticated USING(author_id=auth.uid() OR EXISTS(SELECT 1 FROM public.community_posts p JOIN public.channels c ON c.id=p.channel_id WHERE p.id=post_id AND public.has_space_role(c.space_id,auth.uid(),'manager')));

CREATE OR REPLACE FUNCTION public.atrium_guard_community() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE manager boolean;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM public.channels WHERE id=NEW.channel_id AND type='community') OR length(trim(NEW.title)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Invalid community post'; END IF;
  NEW.score:=0; NEW.pinned:=false; NEW.locked:=false;
 ELSE
  IF NEW.channel_id IS DISTINCT FROM OLD.channel_id OR NEW.author_id IS DISTINCT FROM OLD.author_id THEN RAISE EXCEPTION 'Cannot move or reassign a post'; END IF;
  IF auth.uid() IS NOT NULL THEN
   SELECT public.has_space_role(c.space_id,auth.uid(),'manager') INTO manager FROM public.channels c WHERE c.id=OLD.channel_id;
   IF NEW.score IS DISTINCT FROM OLD.score AND pg_trigger_depth()<2 THEN RAISE EXCEPTION 'Vote totals are automatic'; END IF;
   IF NOT COALESCE(manager,false) AND (NEW.pinned IS DISTINCT FROM OLD.pinned OR NEW.locked IS DISTINCT FROM OLD.locked) THEN RAISE EXCEPTION 'Only managers can pin or lock posts'; END IF;
   IF NEW.title IS DISTINCT FROM OLD.title OR NEW.body IS DISTINCT FROM OLD.body THEN
    IF OLD.author_id<>auth.uid() OR OLD.locked OR NOT public.can_post_to_channel(OLD.channel_id,auth.uid()) THEN RAISE EXCEPTION 'Cannot edit this post'; END IF;
   END IF;
  END IF;
 END IF;
 NEW.updated_at:=now(); RETURN NEW;
END $$;
CREATE TRIGGER atrium_guard_community BEFORE INSERT OR UPDATE ON public.community_posts FOR EACH ROW EXECUTE FUNCTION public.atrium_guard_community();
DROP POLICY IF EXISTS "vote own" ON public.community_post_votes;
CREATE POLICY community_vote_insert ON public.community_post_votes FOR INSERT TO authenticated WITH CHECK(user_id=auth.uid() AND vote IN (-1,1) AND EXISTS(SELECT 1 FROM public.community_posts p WHERE p.id=post_id AND p.deleted_at IS NULL AND NOT p.locked AND public.can_post_to_channel(p.channel_id,auth.uid())));
CREATE POLICY community_vote_update ON public.community_post_votes FOR UPDATE TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid() AND vote IN (-1,1) AND EXISTS(SELECT 1 FROM public.community_posts p WHERE p.id=post_id AND p.deleted_at IS NULL AND NOT p.locked AND public.can_post_to_channel(p.channel_id,auth.uid())));
CREATE POLICY community_vote_delete ON public.community_post_votes FOR DELETE TO authenticated USING(user_id=auth.uid());
CREATE OR REPLACE FUNCTION public.atrium_vote_total() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pid uuid;
BEGIN
 IF TG_OP='DELETE' THEN pid:=OLD.post_id; ELSE pid:=NEW.post_id; END IF;
 UPDATE public.community_posts SET score=(SELECT COALESCE(sum(vote),0) FROM public.community_post_votes WHERE post_id=pid) WHERE id=pid;
 RETURN NULL;
END $$;
CREATE TRIGGER atrium_vote_total AFTER INSERT OR UPDATE OR DELETE ON public.community_post_votes FOR EACH ROW EXECUTE FUNCTION public.atrium_vote_total();

ALTER TABLE public.scheduled_messages ADD COLUMN IF NOT EXISTS failed_at timestamptz, ADD COLUMN IF NOT EXISTS delivery_error text, ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.messages(id);
DROP POLICY IF EXISTS sched_own ON public.scheduled_messages;
CREATE POLICY scheduled_read ON public.scheduled_messages FOR SELECT TO authenticated USING(author_id=auth.uid());
CREATE POLICY scheduled_insert ON public.scheduled_messages FOR INSERT TO authenticated WITH CHECK(author_id=auth.uid() AND sent_at IS NULL AND failed_at IS NULL AND ((channel_id IS NOT NULL AND dm_thread_id IS NULL AND public.can_post_to_channel(channel_id,auth.uid()) AND EXISTS(SELECT 1 FROM public.channels c WHERE c.id=channel_id AND c.type IN ('general','announcement'))) OR (channel_id IS NULL AND dm_thread_id IS NOT NULL AND public.is_dm_participant(dm_thread_id,auth.uid()))));
CREATE POLICY scheduled_delete ON public.scheduled_messages FOR DELETE TO authenticated USING(author_id=auth.uid() AND sent_at IS NULL);
CREATE OR REPLACE FUNCTION public.atrium_validate_schedule() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.send_at<=now() OR length(trim(NEW.body)) NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Choose a future time and a nonempty message'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER atrium_validate_schedule BEFORE INSERT ON public.scheduled_messages FOR EACH ROW EXECUTE FUNCTION public.atrium_validate_schedule();
CREATE OR REPLACE FUNCTION public.deliver_scheduled_messages() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE item record; sent_count integer:=0;
BEGIN
 FOR item IN SELECT * FROM public.scheduled_messages WHERE sent_at IS NULL AND failed_at IS NULL AND send_at<=now() ORDER BY send_at LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
  BEGIN
   IF EXISTS(SELECT 1 FROM public.site_bans WHERE user_id=item.author_id) THEN RAISE EXCEPTION 'Account cannot send'; END IF;
   IF item.channel_id IS NOT NULL AND NOT public.can_post_to_channel(item.channel_id,item.author_id) THEN RAISE EXCEPTION 'Channel access or posting permission changed'; END IF;
   IF item.dm_thread_id IS NOT NULL AND NOT public.is_dm_participant(item.dm_thread_id,item.author_id) THEN RAISE EXCEPTION 'Conversation access changed'; END IF;
   INSERT INTO public.messages(author_id,channel_id,dm_thread_id,parent_id,body) VALUES(item.author_id,item.channel_id,item.dm_thread_id,item.parent_id,item.body);
   UPDATE public.scheduled_messages SET sent_at=now() WHERE id=item.id;
   sent_count:=sent_count+1;
  EXCEPTION WHEN OTHERS THEN
   UPDATE public.scheduled_messages SET failed_at=now(),delivery_error='Not delivered: posting permissions or channel restrictions changed.' WHERE id=item.id;
  END;
 END LOOP;
 RETURN sent_count;
END $$;
REVOKE ALL ON FUNCTION public.deliver_scheduled_messages() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_scheduled_messages() TO service_role;
ALTER TABLE public.channels ADD CONSTRAINT atrium_slowmode_range CHECK(slowmode_seconds BETWEEN 0 AND 86400) NOT VALID;
REVOKE ALL ON FUNCTION public.atrium_validate_post(),public.atrium_guard_community(),public.atrium_vote_total(),public.atrium_validate_schedule() FROM PUBLIC,anon,authenticated;
