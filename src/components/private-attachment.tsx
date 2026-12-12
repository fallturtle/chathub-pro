import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { attachmentPath, externalAttachmentUrl } from "@/lib/attachment-access";
import { toast } from "sonner";

export function PrivateAttachment({ attachment }: { attachment: {
  url: string; storage_path?: string | null; kind: string | null; name: string | null;
} }) {
  const path = attachmentPath(attachment.storage_path, attachment.url);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!path || attachment.kind !== "image") return;
    let disposed = false;
    let objectUrl: string | undefined;
    setImageUrl(null); setFailed(false);
    supabase.storage.from("attachments").download(path, { cacheNonce: crypto.randomUUID() }, { cache: "no-store" }).then(({ data, error }) => {
      if (disposed) return;
      if (error || !data) { setFailed(true); return; }
      objectUrl = URL.createObjectURL(data);
      setImageUrl(objectUrl);
    });
    return () => { disposed = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path, attachment.kind]);

  const download = async () => {
    if (!path || busy) return;
    setBusy(true);
    const { data, error } = await supabase.storage.from("attachments").download(path, { cacheNonce: crypto.randomUUID() }, { cache: "no-store" });
    setBusy(false);
    if (error || !data) { toast.error("This file is unavailable or you no longer have access."); return; }
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url; link.download = attachment.name || "file";
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  if (!path) {
    const url = externalAttachmentUrl(attachment.url);
    if (!url) return <span className="text-xs text-muted-foreground">File unavailable</span>;
    return <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs rounded border p-2">
      {attachment.kind === "image" ? <img src={url} alt={attachment.name ?? ""} className="max-h-64 max-w-xs rounded" /> : attachment.name || "file"}
    </a>;
  }
  return <div className="space-y-1">
    {imageUrl && <img src={imageUrl} alt={attachment.name ?? ""} className="max-h-64 max-w-xs rounded border" />}
    {failed && <span className="text-xs text-muted-foreground">Image unavailable</span>}
    <button type="button" disabled={busy} onClick={download} className="flex items-center gap-2 text-xs px-2 py-1 rounded border bg-muted hover:bg-accent">
      <Download className="h-3 w-3" /> {busy ? "Loading file…" : attachment.name || "file"}
    </button>
  </div>;
}