import { useEffect, useRef, useState } from "react";
import { addonSchema, readAddons, saveAddons, EXAMPLE_ADDON, type Addon } from "@/lib/addons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ConfirmAction } from "@/components/confirm-action";
import { Download, Upload, Trash2, Plus } from "lucide-react";
import { toast } from "sonner";
export function AddonManager() {
  const [addons, setAddons] = useState<Addon[]>([]);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { setAddons(readAddons()); }, []);
  const update = (next: Addon[]) => { saveAddons(next); setAddons(next); };
  const install = (text: string) => {
    if (text.length > 65536) throw new Error("Add-on is too large (64 KB maximum)");
    const parsed = addonSchema.safeParse(JSON.parse(text));
    if (!parsed.success) throw new Error("Invalid add-on: use a JSON command template, not executable code");
    const other = addons.filter(p => p.id !== parsed.data.id);
    if (parsed.data.commands.some(c => other.some(p => p.commands.some(existing => existing.name === c.name)))) throw new Error("Another installed add-on already uses one of these command names");
    update([...other, { ...parsed.data, enabled: true }]);
    toast.success(`${parsed.data.name} installed`);
  };
  const fromUrl = async () => {
    setBusy(true);
    try {
      const target = new URL(url);
      if (target.protocol !== "https:" || target.username || target.password) throw new Error("Use an HTTPS manifest URL without credentials");
      const response = await fetch(target.href, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error("Could not download add-on");
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Empty add-on");
      const chunks: Uint8Array[] = []; let length = 0;
      while (true) { const result = await reader.read(); if (result.done) break; length += result.value.length; if (length > 65536) { await reader.cancel(); throw new Error("Add-on exceeds 64 KB"); } chunks.push(result.value); }
      const bytes = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      install(new TextDecoder().decode(bytes)); setUrl("");
    } catch (error) { toast.error(error instanceof Error ? error.message : "URL could not be loaded; try importing the JSON file instead"); }
    finally { setBusy(false); }
  };
  const downloadExample = () => {
    const blob = new Blob([JSON.stringify(EXAMPLE_ADDON, null, 2)], { type: "application/json" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "atrium-study-addon.json"; link.click(); URL.revokeObjectURL(link.href);
  };
  return <section className="border-t pt-5 space-y-4">
    <h2 className="font-semibold">Outside command add-ons</h2>
    <div className="flex flex-wrap gap-2"><Input className="flex-1 min-w-40" aria-label="Add-on URL" placeholder="https://example.org/addon.json" value={url} onChange={e => setUrl(e.target.value)} /><Button onClick={fromUrl} disabled={busy || !url.trim()}><Plus className="h-4 w-4 mr-2" />Install</Button><Button variant="outline" onClick={() => file.current?.click()}><Upload className="h-4 w-4 mr-2" />Import JSON</Button></div>
    <input type="file" accept="application/json,.json" hidden ref={file} onChange={async e => { const selected = e.target.files?.[0]; if (!selected) return; try { if (selected.size > 65536) throw new Error("Add-on exceeds 64 KB"); install(await selected.text()); } catch (error) { toast.error(error instanceof Error ? error.message : "Import failed"); } finally { if (file.current) file.current.value = ""; } }} />
    {addons.map(addon => <div key={addon.id} className="border rounded-md bg-card p-3 flex items-start gap-3"><div className="min-w-0 flex-1"><h3 className="font-medium">{addon.name} <span className="text-xs text-muted-foreground">{addon.version}</span></h3><p className="text-xs text-muted-foreground">by {addon.author}</p><div className="text-sm mt-2 break-words">{addon.commands.map(c => `/${c.name}`).join(" · ")}</div></div><Switch aria-label={`Enable ${addon.name}`} checked={addon.enabled} onCheckedChange={enabled => update(addons.map(p => p.id === addon.id ? { ...p, enabled } : p))} /><ConfirmAction title={`Remove ${addon.name}?`} description="Its commands will no longer be available on this device." onConfirm={() => update(addons.filter(p => p.id !== addon.id))}><Button variant="ghost" size="icon" aria-label={`Remove ${addon.name}`}><Trash2 className="h-4 w-4" /></Button></ConfirmAction></div>)}
    <details className="text-sm"><summary className="cursor-pointer font-medium">Add-on format & safety</summary><p className="text-muted-foreground mt-2">Add-ons are stored on this device. Commands insert text into your draft; you choose when to send. Only JSON templates are accepted: no JavaScript, access to chats, or session credentials. URL hosts must allow browser downloads. Built-in commands cannot be overridden.</p><pre className="bg-muted rounded-md p-3 overflow-x-auto text-xs mt-3">{JSON.stringify(EXAMPLE_ADDON, null, 2)}</pre><p className="text-muted-foreground mt-2">Templates support {"{{args}}"} and {"{{username}}"}.</p><Button variant="outline" className="mt-3" onClick={downloadExample}><Download className="h-4 w-4 mr-2" />Download example</Button></details>
  </section>;
}
