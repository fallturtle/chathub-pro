CREATE INDEX IF NOT EXISTS community_replies_post_created_idx ON public.community_replies(post_id,created_at);
CREATE INDEX IF NOT EXISTS community_replies_author_idx ON public.community_replies(author_id);
CREATE INDEX IF NOT EXISTS scheduled_messages_pending_idx ON public.scheduled_messages(send_at) WHERE sent_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS scheduled_messages_author_send_idx ON public.scheduled_messages(author_id,send_at);
CREATE INDEX IF NOT EXISTS scheduled_messages_parent_idx ON public.scheduled_messages(parent_id);
