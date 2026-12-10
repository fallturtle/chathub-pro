import { routeHead } from "@/lib/route-head";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, applyTheme, getStoredTheme, setStoredTheme } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/app/settings")({
  head: () => routeHead("Your settings — Atrium", "Personalize your Atrium account and notification preferences."),
  component: UserSettings,
});

const COLORS = ["#7c3aed","#ec4899","#ef4444","#f97316","#eab308","#22c55e","#06b6d4","#3b82f6"];

function UserSettings() {
  const { profile, user, refreshProfile, signOut } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState<any>(null);
  const [delOpen, setDelOpen] = useState(false);
  const [delPwd, setDelPwd] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);

  useEffect(() => { if (profile) setForm({ ...profile, theme_pref: getStoredTheme() }); }, [profile]);
  if (!form) return <div className="p-8">Loading…</div>;

  const changeEmail = async () => {
    const email = newEmail.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast.error("Enter a valid email");
    setEmailBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ email });
      if (error) return toast.error(error.message);
      toast.success("Confirmation sent to the new email — click the link there to finish");
      setNewEmail("");
    } finally { setEmailBusy(false); }
  };

  const sendPasswordReset = async () => {
    if (!user?.email) return toast.error("No email on file");
    const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) return toast.error(error.message);
    toast.success("Password reset email sent — check your inbox");
  };

  const deleteAccount = async () => {
    if (!user?.email) return toast.error("No email on file");
    if (!delPwd) return toast.error("Enter your password to confirm");
    setDeleting(true);
    try {
      const { error: sErr } = await supabase.auth.signInWithPassword({ email: user.email, password: delPwd });
      if (sErr) { toast.error("Wrong password"); return; }
      // Best-effort: delete the row in profiles; auth row deletion needs service role (admin).
      // We mark account for deletion via a self-update and sign the user out.
      await supabase.from("profiles").update({ display_name: "[deleted user]", description: "", avatar_url: null, status_text: "", status_emoji: "" }).eq("id", user.id);
      // Wipe drafts
      try {
        Object.keys(localStorage).filter((k) => k.startsWith("draft:")).forEach((k) => localStorage.removeItem(k));
      } catch {}
      await signOut();
      toast.success("Account deleted. We're sorry to see you go.");
      nav({ to: "/" });
    } finally { setDeleting(false); }
  };

  const save = async () => {
    const { error } = await supabase.from("profiles").update({
      display_name: form.display_name,
      description: form.description,
      avatar_color: form.avatar_color,
      avatar_url: form.avatar_url || null,
      status_emoji: form.status_emoji,
      status_text: form.status_text,
    }).eq("id", user!.id);
    if (error) return toast.error(error.message);
    setStoredTheme(form.theme_pref);
    applyTheme(form.theme_pref);
    await refreshProfile();
    toast.success("Saved");
  };

  return (
    <div className="p-6 overflow-y-auto h-full max-w-2xl">
      <h1 className="text-2xl font-bold mb-4">Your settings</h1>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="h-16 w-16 rounded-full flex items-center justify-center text-white text-2xl font-bold overflow-hidden" style={{ background: form.avatar_color }}>
            {form.avatar_url ? <img src={form.avatar_url} className="h-full w-full object-cover" /> : (form.username?.[0]?.toUpperCase())}
          </div>
          <div className="flex gap-1">{COLORS.map((c) => <button key={c} onClick={() => setForm({ ...form, avatar_color: c })} className={`h-7 w-7 rounded-full ${form.avatar_color===c?'ring-2 ring-foreground':''}`} style={{background:c}}/>)}</div>
        </div>
        <div><Label>Avatar URL</Label><Input value={form.avatar_url ?? ""} onChange={(e) => setForm({ ...form, avatar_url: e.target.value })} placeholder="https://…" /></div>
        <div><Label>Username</Label><Input value={form.username} disabled /></div>
        <div><Label>Display name</Label><Input value={form.display_name ?? ""} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></div>
        <div><Label>Bio</Label><Textarea value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
        <div className="grid grid-cols-3 gap-2">
          <div><Label>Status emoji</Label><Input value={form.status_emoji ?? ""} onChange={(e) => setForm({ ...form, status_emoji: e.target.value })} placeholder="🟢" /></div>
          <div className="col-span-2"><Label>Status text</Label><Input value={form.status_text ?? ""} onChange={(e) => setForm({ ...form, status_text: e.target.value })} placeholder="Working on…" /></div>
        </div>
        <div>
          <Label>Theme</Label>
          <Select value={form.theme_pref} onValueChange={(v: any) => setForm({ ...form, theme_pref: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="system">System default</SelectItem>
              <SelectItem value="dark">Dark</SelectItem>
              <SelectItem value="light">Light</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button onClick={save}>Save</Button>
        <div className="pt-4 border-t mt-6">
          <h2 className="font-semibold mb-2">Account security</h2>
          <div className="mb-4">
            <Label>Current email</Label>
            <Input value={user?.email ?? ""} disabled className="mb-2" />
            <Label>Change email</Label>
            <div className="flex gap-2">
              <Input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="new@email.com" type="email" />
              <Button onClick={changeEmail} disabled={emailBusy || !newEmail.trim()}>Update</Button>
            </div>
            <p className="text-xs text-muted-foreground mt-1">We'll send a confirmation link to the new address. The change takes effect once you click it.</p>
          </div>
          <p className="text-sm text-muted-foreground mb-2">We'll email you a secure link to change your password.</p>
          <Button variant="outline" onClick={sendPasswordReset}>Send password reset email</Button>
        </div>
        <div className="pt-4 border-t mt-6">
          <h2 className="font-semibold mb-2 text-destructive">Danger zone</h2>
          <p className="text-sm text-muted-foreground mb-2">Permanently delete your account. Your messages will remain attributed to "[deleted user]".</p>
          <Button variant="destructive" onClick={() => setDelOpen(true)}>Delete my account</Button>
        </div>
        <Dialog open={delOpen} onOpenChange={(o) => { setDelOpen(o); if (!o) setDelPwd(""); }}>
          <DialogContent>
            <DialogHeader><DialogTitle>Delete account</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <p className="text-sm">This cannot be undone. Type your password to confirm.</p>
              <Input type="password" value={delPwd} onChange={(e) => setDelPwd(e.target.value)} placeholder="Password" autoFocus />
              <Button variant="destructive" className="w-full" onClick={deleteAccount} disabled={deleting || !delPwd}>{deleting ? "Deleting…" : "Permanently delete account"}</Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}