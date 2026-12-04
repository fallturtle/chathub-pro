import { z } from "zod";

const command = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_-]{1,31}$/),
  desc: z.string().min(1).max(160),
  template: z.string().min(1).max(2000),
}).strict();
export const addonSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{2,64}$/),
  name: z.string().min(1).max(80),
  version: z.string().min(1).max(32),
  author: z.string().min(1).max(80),
  commands: z.array(command).min(1).max(30),
}).strict().refine((p) => new Set(p.commands.map((c) => c.name)).size === p.commands.length, "Duplicate command names");
export type Addon = z.infer<typeof addonSchema> & { enabled: boolean };
const KEY = "atrium:command-addons";
export function readAddons(): Addon[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const { enabled, ...manifest } = row;
      const result = addonSchema.safeParse(manifest);
      return result.success ? [{ ...result.data, enabled: enabled !== false }] : [];
    });
  } catch { return []; }
}
export function saveAddons(addons: Addon[]) {
  localStorage.setItem(KEY, JSON.stringify(addons));
  window.dispatchEvent(new Event("atrium:plugins-changed"));
}
export function renderAddonCommand(template: string, args: string, username: string) {
  return template.replace(/\{\{(args|username)\}\}/g, (_, variable: string) => variable === "args" ? args : username).slice(0, 4000);
}
export const EXAMPLE_ADDON = {
  id: "study-pack", name: "Study pack", version: "1.0.0", author: "Your community",
  commands: [{ name: "study", desc: "Invite classmates to study", template: "📚 @{{username}} is studying {{args}}. Who wants to join?" }],
};