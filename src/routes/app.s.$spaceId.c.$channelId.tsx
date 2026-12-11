import { routeHead } from "@/lib/route-head";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useServerFn } from "@tanstack/react-start";
import { unlockChannel, setChannelPassword } from "@/lib/chat.functions";
import { MessageList } from "@/components/message-list";
import { MessageComposer, type ReplyTarget } from "@/components/message-composer";
import { Hash, Megaphone, BookOpen, Link as LinkIcon, Lock, Pencil, Trash2, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmAction } from "@/components/confirm-action";
import { linkify } from "@/lib/linkify";
import { toast } from "sonner";
import { useNavigate } from "@tanstack/react-router";
import { ThreadsPanel } from "@/components/threads-panel";
import { CommunityChannel } from "@/components/community-channel";
import { ChannelAppearance, channelColorClass, type ChannelAppearanceValue } from "@/components/channel-appearance";
import { MessageSquare } from "lucide-react";

export const Route = createFileRoute("/app/s/$spaceId/c/$channelId")({
  head: () => routeHead("Channel conversation — Atrium", "Chat, discuss community posts, and schedule messages in Atrium."),
  component: ChannelRoute,
});

const ICONS: Record<string, any> = { general: Hash, announcement: Megaphone, rules: BookOpen, links: LinkIcon, locked: Lock };

function ChannelRoute() {
  const { spaceId, channelId } = Route.useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const unlock = useServerFn(unlockChannel);
  const [channel, setChannel] = useState<any>(null);
  const [role, setRole] = useState<string>("member");
  const [hasAccess, setHasAccess] = useState(false);
  const [pwd, setPwd] = useState("");
  const [blocked, setBlocked] = useState<string[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [threadsOpen, setThreadsOpen] = useState(false);
  const [threadParent, setThreadParent] = useState<any | null>(null);
  const [replyTo, setReplyTo] = useState<ReplyTarget>(null);

  const reload = async () => {
    const { data } = await supabase.from("channels").select("*").eq("id", channelId).maybeSingle();
    setChannel(data);
  };

  useEffect(() => {
    if (!user) return;
    reload();
    setHasAccess(false); // lock every time the channel is entered
    setPwd("");
    supabase.from("space_members").select("role").eq("space_id", spaceId).eq("user_id", user.id).maybeSingle().then(({ data }) => setRole((data as any)?.role ?? "member"));
    supabase.from("filters_blocked").select("word").eq("space_id", spaceId).then(({ data }) => setBlocked((data ?? []).map((r: any) => r.word)));
    // Revoke any prior unlock so leaving auto-locks
    supabase.from("channel_access").delete().match({ channel_id: channelId, user_id: user.id });
    return () => {
      supabase.from("channel_access").delete().match({ channel_id: channelId, user_id: user.id });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, spaceId, user]);

  if (!channel) return <div className="p-8 text-muted-foreground">Loading…</div>;

  const Icon = ICONS[channel.type] ?? Hash;
  const canManage = role === "owner" || role === "manager";
  const isLocked = channel.type === "locked" && !hasAccess;
  const isAnnouncement = channel.type === "announcement";
  const canPost = !isLocked && (!isAnnouncement || canManage);

  const tryUnlock = async () => {
    try {
      await unlock({ data: { channelId, password: pwd } });
      setHasAccess(true);
      toast.success("Unlocked");
    } catch (e: any) {
      toast.error(e?.message ?? "Wrong password");
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 w-full">
      <header className={`border-b px-3 py-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 shrink-0 ${channelColorClass(channel.color)}`}>
        <div className="flex items-center gap-2 min-w-0">
        <span className="channel-symbol text-xl shrink-0">{channel.emoji || <Icon className="h-5 w-5" />}</span>
        <div className="min-w-0">
          <div className="font-semibold truncate">{channel.name}</div>
          <div className="hidden sm:flex items-center gap-2">
            {channel.slowmode_seconds > 0 && <span className="text-xs text-muted-foreground">{channel.slowmode_seconds}s slowmode</span>}
            {channel.type !== "general" && <span className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{channel.type}</span>}
          </div>
          {channel.topic && <div className="text-xs text-muted-foreground truncate">{channel.topic}</div>}
        </div>
        </div>
        <div className="flex items-center shrink-0 gap-0 sm:gap-1">
        {canManage && (
          <>
            <Button aria-label="Edit channel" size="icon" variant="ghost" onClick={() => setEditOpen(true)}><Pencil className="h-4 w-4" /></Button>
            <ConfirmAction title="Delete this channel?" description="Messages and channel content here may be removed. This cannot be undone." confirmLabel="Delete channel" onConfirm={async () => {
              const { count } = await supabase.from("channels").select("id", { count: "exact", head: true }).eq("space_id", spaceId);
              if ((count ?? 0) <= 1) return toast.error("A space must have at least one channel");
              const { error } = await supabase.from("channels").delete().eq("id", channelId);
              if (error) toast.error(error.message);
              else nav({ to: "/app/s/$spaceId", params: { spaceId } });
            }}>
              <Button size="icon" variant="ghost" aria-label="Delete channel" className="h-8 w-8"><Trash2 className="h-4 w-4" /></Button>
            </ConfirmAction>
          </>
        )}
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setPinnedOpen(true)} title="Pinned"><Pin className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setThreadsOpen(true)} title="Threads"><MessageSquare className="h-4 w-4" /></Button>
        </div>
      </header>

      {isLocked ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-sm text-center space-y-3">
            <Lock className="h-10 w-10 mx-auto text-muted-foreground" />
            <h2 className="font-semibold text-lg">This channel is locked</h2>
            <p className="text-sm text-muted-foreground">Enter the password to unlock.</p>
            <Input type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} onKeyDown={(e) => e.key === "Enter" && tryUnlock()} />
            <Button onClick={tryUnlock} className="w-full" disabled={!pwd}>Unlock</Button>
          </div>
        </div>
      ) : channel.type === "community" ? <CommunityChannel channelId={channelId} canManage={canManage} blockedWords={blocked} /> : channel.type === "rules" || channel.type === "links" ? (
        <RulesOrLinksView channel={channel} canManage={canManage} onSaved={reload} />
      ) : (
        <>
          <MessageList
            channelId={channelId}
            spaceId={spaceId}
            parentId={null}
            blockedWords={blocked}
            canManage={canManage}
            onReply={setReplyTo}
            onOpenThread={(m) => { setThreadParent(m); setThreadsOpen(true); }}
          />
          <MessageComposer
            channelId={channelId}
            spaceId={spaceId}
            canManageCustom={canManage}
            disabled={!canPost}
            placeholder={isAnnouncement ? "Announcement…" : `Message #${channel.name}`}
            replyTo={replyTo}
            onClearReply={() => setReplyTo(null)}
          />
        </>
      )}

      <EditChannelDialog open={editOpen} onOpenChange={setEditOpen} channel={channel} onSaved={reload} />
      <ThreadsPanel
        open={threadsOpen}
        onOpenChange={(v) => { setThreadsOpen(v); if (!v) setThreadParent(null); }}
        channelId={channelId}
        spaceId={spaceId}
        blockedWords={blocked}
        canManage={canManage}
      />
      <Dialog open={pinnedOpen} onOpenChange={setPinnedOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] flex flex-col">
          <DialogHeader><DialogTitle><Pin className="inline h-4 w-4 mr-2" />Pinned messages</DialogTitle></DialogHeader>
          <div className="flex-1 overflow-hidden flex flex-col min-h-[300px]">
            <MessageList channelId={channelId} spaceId={spaceId} blockedWords={blocked} canManage={canManage} pinnedOnly />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RulesOrLinksView({ channel, canManage, onSaved }: { channel: any; canManage: boolean; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(channel.body?.text ?? "");

  useEffect(() => { setBody(channel.body?.text ?? ""); }, [channel.id, channel.body]);

  const save = async () => {
    const { error } = await supabase.from("channels").update({ body: { text: body } }).eq("id", channel.id);
    if (error) return toast.error(error.message);
    toast.success("Saved");
    setEditing(false);
    onSaved();
  };

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto">
        {editing ? (
          <div className="space-y-3">
            <Textarea rows={20} value={body} onChange={(e) => setBody(e.target.value)} placeholder={channel.type === "rules" ? "1. Be kind\n2. No spam\n…" : "https://example.com — important link"} />
            <div className="flex gap-2">
              <Button onClick={save}>Save</Button>
              <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <>
            <article className="prose prose-sm dark:prose-invert max-w-none whitespace-pre-wrap">
              {body ? linkify(body) : <span className="text-muted-foreground">{canManage ? "Click edit to add content." : "Nothing here yet."}</span>}
            </article>
            {canManage && <Button className="mt-4" variant="outline" onClick={() => setEditing(true)}><Pencil className="h-4 w-4 mr-2" />Edit</Button>}
          </>
        )}
      </div>
    </div>
  );
}

function EditChannelDialog({ open, onOpenChange, channel, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; channel: any; onSaved: () => void }) {
  const [name, setName] = useState(channel.name);
  const [appearance, setAppearance] = useState<ChannelAppearanceValue>({ emoji: channel.emoji ?? "", color: channel.color ?? "default", category: channel.category ?? "", slowmode_seconds: channel.slowmode_seconds ?? 0 });
  const [topic, setTopic] = useState(channel.topic ?? "");
  const [pwd, setPwd] = useState("");
  const setPassword = useServerFn(setChannelPassword);
  useEffect(() => { setName(channel.name); setTopic(channel.topic ?? ""); setPwd(""); setAppearance({ emoji: channel.emoji ?? "", color: channel.color ?? "default", category: channel.category ?? "", slowmode_seconds: channel.slowmode_seconds ?? 0 }); }, [channel.id]);
  const save = async () => {
    const slug = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 32);
    const { error } = await supabase.from("channels").update({ name: slug, topic, ...appearance, emoji: appearance.emoji || null, category: appearance.category.trim() || null }).eq("id", channel.id);
    if (error) return toast.error(error.message);
    if (channel.type === "locked" && pwd) {
      try { await setPassword({ data: { channelId: channel.id, password: pwd } }); }
      catch (e: any) { return toast.error(e?.message ?? "Failed to set password"); }
    }
    toast.success("Channel updated");
    onOpenChange(false);
    onSaved();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit channel</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><label className="text-sm font-medium">Name</label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><label className="text-sm font-medium">Topic</label><Input value={topic} onChange={(e) => setTopic(e.target.value)} /></div>
          {channel.type === "locked" && (
            <div>
              <label className="text-sm font-medium">Set or change password</label>
              <Input type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} placeholder="Leave blank to keep" />
            </div>
          )}
          <ChannelAppearance value={appearance} onChange={setAppearance} />
          <Button className="w-full" onClick={save}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}