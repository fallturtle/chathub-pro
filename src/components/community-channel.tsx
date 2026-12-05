import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmAction } from "@/components/confirm-action";
import { ArrowUp, ArrowDown, Plus, Pin, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { maskBlockedWords } from "@/lib/text-filter";
import { linkify } from "@/lib/linkify";

type Post = Tables<"community_posts">;
type Reply = Tables<"community_replies">;
export function CommunityChannel({ channelId, canManage, blockedWords }: { channelId: string; canManage: boolean; blockedWords: string[] }) {
  const { user } = useAuth();
  const [posts, setPosts] = useState<Post[]>([]);
  const [votes, setVotes] = useState<Record<string, number>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [active, setActive] = useState<Post | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [reply, setReply] = useState("");
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sort, setSort] = useState("new");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const { data, error } = await supabase.from("community_posts").select("*").eq("channel_id", channelId).is("deleted_at", null).order("pinned", { ascending: false }).order(sort === "top" ? "score" : "created_at", { ascending: false });
    if (error) return toast.error(error.message);
    const list = data ?? [];
    setPosts(list);
    if (active) setActive(list.find(p => p.id === active.id) ?? null);
    if (!list.length) return;
    const { data: allReplies } = await supabase.from("community_replies").select("*").in("post_id", list.map(p => p.id)).order("created_at");
    setReplies(allReplies ?? []);
    const ids = [...new Set([...list.map(p => p.author_id), ...(allReplies ?? []).map(r => r.author_id)])];
    const { data: profiles } = await supabase.from("profiles").select("id,username,display_name").in("id", ids);
    setNames(Object.fromEntries((profiles ?? []).map(p => [p.id, p.display_name || p.username])));
    if (user) {
      const { data: mine } = await supabase.from("community_post_votes").select("post_id,vote").eq("user_id", user.id).in("post_id", list.map(p => p.id));
      setVotes(Object.fromEntries((mine ?? []).map(v => [v.post_id, v.vote])));
    }
  };
  useEffect(() => {
    void load();
    const interval = setInterval(() => { void load(); }, 10000);
    return () => clearInterval(interval);
  }, [channelId, sort, user?.id, active?.id]);
  const vote = async (p: Post, value: number) => {
    if (!user) return;
    const result = votes[p.id] === value
      ? await supabase.from("community_post_votes").delete().match({ post_id: p.id, user_id: user.id })
      : await supabase.from("community_post_votes").upsert({ post_id: p.id, user_id: user.id, vote: value });
    if (result.error) toast.error(result.error.message); else await load();
  };
  const create = async () => {
    if (!user || !title.trim() || busy) return;
    setBusy(true);
    const { error } = await supabase.from("community_posts").insert({ channel_id: channelId, author_id: user.id, title: title.trim(), body: body.trim() });
    setBusy(false);
    if (error) return toast.error(error.message);
    setCreating(false); setTitle(""); setBody(""); await load();
  };
  const update = async (p: Post, patch: Partial<Post>) => {
    const { error } = await supabase.from("community_posts").update(patch).eq("id", p.id);
    if (error) toast.error(error.message); else await load();
  };
  const sendReply = async () => {
    if (!user || !active || !reply.trim() || busy) return;
    setBusy(true);
    const { error } = await supabase.from("community_replies").insert({ post_id: active.id, author_id: user.id, body: reply.trim() });
    setBusy(false);
    if (error) return toast.error(error.message);
    setReply(""); await load();
  };
  const text = (value: string) => linkify(maskBlockedWords(value, blockedWords));
  return <div className="flex-1 overflow-y-auto p-4 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex gap-1"><Button size="sm" variant={sort === "new" ? "secondary" : "ghost"} onClick={() => setSort("new")}>New</Button><Button size="sm" variant={sort === "top" ? "secondary" : "ghost"} onClick={() => setSort("top")}>Top</Button></div><Button onClick={() => setCreating(true)}><Plus className="h-4 w-4 mr-2" />New post</Button></div>
    {!posts.length && <p className="text-muted-foreground text-sm py-8 text-center">No community posts yet.</p>}
    {posts.map(p => <article key={p.id} className="flex gap-3 border rounded-md p-3 bg-card">
      <div className="flex flex-col items-center shrink-0"><Button aria-label={`Upvote ${p.title}`} size="icon" variant={votes[p.id] === 1 ? "secondary" : "ghost"} onClick={() => vote(p, 1)} disabled={p.locked}><ArrowUp className="h-4 w-4" /></Button><strong className="text-sm">{p.score}</strong><Button aria-label={`Downvote ${p.title}`} size="icon" variant={votes[p.id] === -1 ? "secondary" : "ghost"} onClick={() => vote(p, -1)} disabled={p.locked}><ArrowDown className="h-4 w-4" /></Button></div>
      <div className="min-w-0 flex-1"><div className="text-xs text-muted-foreground">{names[p.author_id] || "Member"} · {new Date(p.created_at).toLocaleDateString()}</div><Button variant="link" className="p-0 h-auto text-left whitespace-normal justify-start text-lg my-1" onClick={() => setActive(p)}>{p.pinned && <Pin className="h-3 w-3 mr-1" />}{p.locked && <Lock className="h-3 w-3 mr-1" />}{maskBlockedWords(p.title, blockedWords)}</Button><div className="text-sm whitespace-pre-wrap break-words">{text(p.body ?? "")}</div><Button variant="ghost" size="sm" className="mt-2" onClick={() => setActive(p)}>{replies.filter(r => r.post_id === p.id).length} replies</Button>
      {canManage && <><Button variant="ghost" size="icon" title="Pin post" onClick={() => update(p, { pinned: !p.pinned })}><Pin className="h-4 w-4" /></Button><Button variant="ghost" size="icon" title="Lock replies" onClick={() => update(p, { locked: !p.locked })}><Lock className="h-4 w-4" /></Button></>}
      {(canManage || p.author_id === user?.id) && <ConfirmAction title="Delete this post?" description="It will no longer appear in this channel." onConfirm={() => update(p, { deleted_at: new Date().toISOString() })}><Button size="icon" variant="ghost" aria-label={`Delete ${p.title}`}><Trash2 className="h-4 w-4" /></Button></ConfirmAction>}</div>
    </article>)}
    <Dialog open={creating} onOpenChange={setCreating}><DialogContent><DialogHeader><DialogTitle>New community post</DialogTitle></DialogHeader><Input aria-label="Post title" placeholder="Title" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /><Textarea aria-label="Post body" placeholder="What's on your mind?" rows={5} maxLength={10000} value={body} onChange={e => setBody(e.target.value)} /><Button disabled={!title.trim() || busy} onClick={create}>Post</Button></DialogContent></Dialog>
    <Dialog open={!!active} onOpenChange={open => { if (!open) setActive(null); }}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>{active ? maskBlockedWords(active.title, blockedWords) : "Discussion"}</DialogTitle></DialogHeader><div className="whitespace-pre-wrap break-words text-sm">{text(active?.body ?? "")}</div>{replies.filter(r => r.post_id === active?.id).map(r => <div key={r.id} className="border-t pt-3"><div className="text-xs text-muted-foreground">{names[r.author_id] || "Member"}</div><div className="whitespace-pre-wrap break-words text-sm">{text(r.body)}</div></div>)}{active?.locked ? <p className="text-sm text-muted-foreground">Replies are locked.</p> : <><Textarea aria-label="Community reply" value={reply} onChange={e => setReply(e.target.value)} placeholder="Write a reply…" maxLength={10000} /><Button onClick={sendReply} disabled={!reply.trim() || busy}>Reply</Button></>}</DialogContent></Dialog>
  </div>;
}
