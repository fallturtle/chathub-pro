// Uploaded objects never fall back to their former public URLs.
export function attachmentPath(storagePath: string | null | undefined, url: string): string | null {
  if (storagePath) return storagePath;
  try {
    const path = new URL(url).pathname;
    const prefix = "/storage/v1/object/public/attachments/";
    if (path.startsWith(prefix)) return decodeURIComponent(path.slice(prefix.length));
  } catch { /* External or malformed link. */ }
  return null;
}

export function externalAttachmentUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch { return null; }
}