import { routeHead } from "@/lib/route-head";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";
import { MessageList } from "@/components/message-list";
import { MessageComposer } from "@/components/message-composer";

export const Route = createFileRoute("/app/dm/$threadId")({
  head: () => routeHead("Direct conversation — Atrium", "Your private Atrium conversation and scheduled messages."),
  component: DmRoute,
});

function DmRoute() {
  const { threadId } = Route.useParams();
  const { user } = useAuth();
  const [other, setOther] = useState<any>(null);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data: part } = await supabase
        .from("dm_participants")
        .select("user_id")
        .eq("thread_id", threadId)
        .neq("user_id", user.id)
        .maybeSingle();
      if (!part) { setOther(null); return; }
      const { data: prof } = await supabase
        .from("profiles")
        .select("id,username,display_name,avatar_color,avatar_url")
        .eq("id", (part as any).user_id)
        .maybeSingle();
      setOther(prof ?? null);
    })();
  }, [threadId, user]);

  return (
    <div className="flex flex-col h-full min-h-0 w-full">
      <header className="border-b px-3 py-2 flex items-center gap-3 shrink-0">
        <Button asChild size="icon" variant="ghost" className="md:hidden shrink-0"><Link to="/app" aria-label="Back to direct messages"><ArrowLeft className="h-5 w-5" /></Link></Button>
        <div className="h-8 w-8 shrink-0 rounded-full overflow-hidden flex items-center justify-center text-white text-sm" style={{ background: other?.avatar_color ?? "#7c3aed" }}>
          {other?.avatar_url
            ? <img src={other.avatar_url} alt="" className="h-full w-full object-cover" />
            : (other?.username ?? "?")[0]?.toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="font-semibold truncate">{other?.display_name || other?.username || "Loading conversation…"}</div>
          {other?.username && <div className="text-xs text-muted-foreground">@{other.username}</div>}
        </div>
      </header>
      <MessageList dmThreadId={threadId} />
      <MessageComposer dmThreadId={threadId} placeholder={`Message @${other?.username ?? ""}`} />
    </div>
  );
}