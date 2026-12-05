-- lovable-cron-fallback-reviewed: User chose one-minute delivery; SQL-only timed queue wakes on insert and unschedules after drain.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE OR REPLACE FUNCTION public.process_scheduled_queue() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE count_sent integer; job_id bigint;
BEGIN
 count_sent:=public.deliver_scheduled_messages();
 PERFORM pg_advisory_xact_lock(918273);
 IF NOT EXISTS(SELECT 1 FROM public.scheduled_messages WHERE sent_at IS NULL AND failed_at IS NULL) THEN
  SELECT jobid INTO job_id FROM cron.job WHERE jobname='atrium-scheduled-delivery';
  IF job_id IS NOT NULL THEN PERFORM cron.unschedule(job_id); END IF;
 END IF;
 RETURN count_sent;
END $$;
CREATE OR REPLACE FUNCTION public.wake_scheduled_delivery() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(918273);
 IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='atrium-scheduled-delivery') THEN
  PERFORM cron.schedule('atrium-scheduled-delivery','* * * * *','SELECT public.process_scheduled_queue();');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER wake_scheduled_delivery AFTER INSERT ON public.scheduled_messages FOR EACH ROW EXECUTE FUNCTION public.wake_scheduled_delivery();
REVOKE ALL ON FUNCTION public.wake_scheduled_delivery(),public.process_scheduled_queue() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.process_scheduled_queue() TO service_role;
