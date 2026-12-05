import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./use-auth";
import { isMuted } from "@/lib/chat-rules";
export function usePostingStatus(channelId?: string) {
  const { user } = useAuth();
  const [reason, setReason] = useState("");
  useEffect(() => {
    setReason("");
    if (!channelId || !user) return;
    let cancelled = false;
    const load = async () => {
      const { data: channel } = await supabase.from("channels").select("space_id").eq("id", channelId).maybeSingle();
      if (!channel || cancelled) return;
      const { data: member } = await supabase.from("space_members").select("banned,muted_until").match({ space_id: channel.space_id, user_id: user.id }).maybeSingle();
      if (!cancelled) setReason(!member || member.banned ? "You cannot post in this space." : isMuted(member.muted_until) ? `You are muted until ${new Date(member.muted_until ?? "").toLocaleString()}.` : "");
    };
    void load();
    const timer = setInterval(load, 5000);
    window.addEventListener("focus", load);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener("focus", load); };
  }, [channelId, user?.id]);
  return reason;
}
