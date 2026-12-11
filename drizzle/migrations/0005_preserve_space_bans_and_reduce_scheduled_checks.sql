CREATE OR REPLACE FUNCTION public.preserve_space_ban_on_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF OLD.banned AND EXISTS (SELECT 1 FROM public.spaces WHERE id = OLD.space_id) THEN
    RAISE EXCEPTION 'A space ban cannot be cleared by leaving. A manager must unban this account first.';
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.preserve_space_ban_on_delete() FROM public, anon, authenticated;
CREATE TRIGGER preserve_space_ban BEFORE DELETE ON public.space_members FOR EACH ROW EXECUTE FUNCTION public.preserve_space_ban_on_delete();

CREATE OR REPLACE FUNCTION public.wake_scheduled_delivery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(918273);
  IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='atrium-scheduled-delivery') THEN
    PERFORM cron.schedule('atrium-scheduled-delivery','41 * * * *','SELECT public.process_scheduled_queue();');
  END IF;
  RETURN NEW;
END;
$$;
DO $$ DECLARE existing_job bigint; BEGIN
 SELECT jobid INTO existing_job FROM cron.job WHERE jobname='atrium-scheduled-delivery';
 IF existing_job IS NOT NULL THEN PERFORM cron.alter_job(existing_job, schedule := '41 * * * *'); END IF;
END $$;