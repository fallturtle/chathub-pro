import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmAction } from "@/components/confirm-action";
import { futureSendTime } from "@/lib/chat-rules";
import { Clock, Trash2 } from "lucide-react";
import { toast } from "sonner";
export function ScheduledMessages({ open, onOpenChange, channelId, dmThreadId, body, parentId, onScheduled }: { open: boolean; onOpenChange: (v: boolean) => void; channelId?: string; dmThreadId?: string; body: string; parentId?: string | null; onScheduled: () => void }) {
  const { user } = useAuth();
  const [time, setTime] = useState("");
  const [items, setItems] = useState<Tables<"scheduled_messages">[]>([]);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (!user) return;
    let query = supabase.from("scheduled_messages").select("*").eq("author_id", user.id).is("sent_at", null).order("send_at");
    if (channelId) query = query.eq("channel_id", channelId);
    else if (dmThreadId) query = query.eq("dm_thread_id", dmThreadId);
    const { data, error } = await query;
    if (error) toast.error(error.message); else setItems(data ?? []);
  };
  useEffect(() => { if (open) { void load(); const timer = setInterval(load, 5000); return () => clearInterval(timer); } }, [open, channelId, dmThreadId]);
  const schedule = async () => {
    if (!user || busy || !body.trim()) return;
    try {
      const sendAt = futureSendTime(time);
      setBusy(true);
      const { error } = await supabase.from("scheduled_messages").insert({ author_id: user.id, channel_id: channelId ?? null, dm_thread_id: dmThreadId ?? null, parent_id: parentId ?? null, body: body.trim(), send_at: sendAt });
      if (error) throw error;
      toast.success("Message scheduled"); setTime(""); onScheduled(); await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not schedule message"); }
    finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogHeader><DialogTitle><Clock className="inline h-4 w-4 mr-2" />Scheduled messages</DialogTitle></DialogHeader>
    {body.trim() && <section className="space-y-3"><div className="text-sm whitespace-pre-wrap break-words max-h-32 overflow-y-auto">{body}</div><Label>Send at (your local time)<Input aria-label="Scheduled send time" type="datetime-local" value={time} onChange={e => setTime(e.target.value)} /></Label><Button disabled={!time || busy} onClick={schedule}>Schedule message</Button></section>}
    <p className="text-xs text-muted-foreground">Delivery is checked hourly; messages may arrive up to one hour after your chosen time.</p>
    <div className="space-y-3 max-h-72 overflow-y-auto">{!items.length && <p className="text-sm text-muted-foreground">No pending messages.</p>}{items.map(item => <div key={item.id} className="border-t pt-3 flex gap-2"><div className="flex-1 min-w-0"><div className="text-xs text-muted-foreground">{new Date(item.send_at).toLocaleString()}</div><p className="text-sm whitespace-pre-wrap break-words">{item.body}</p>{item.failed_at && <p className="text-xs text-destructive">{item.delivery_error}</p>}</div><ConfirmAction title="Cancel this scheduled message?" description="It will not be sent." confirmLabel="Cancel message" onConfirm={async () => { const { error } = await supabase.from("scheduled_messages").delete().eq("id", item.id); if (error) toast.error(error.message); else await load(); }}><Button variant="ghost" size="icon" aria-label="Cancel scheduled message"><Trash2 className="h-4 w-4" /></Button></ConfirmAction></div>)}</div>
  </DialogContent></Dialog>;
}
