import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
export const CHANNEL_COLORS = ["default", "rose", "green", "gold", "cyan", "violet"];
export function channelColorClass(value: string | null) {
  return CHANNEL_COLORS.includes(value ?? "") ? `channel-tone-${value}` : "channel-tone-default";
}
export type ChannelAppearanceValue = { emoji: string; color: string; category: string; slowmode_seconds: number };
export function ChannelAppearance({ value, onChange }: { value: ChannelAppearanceValue; onChange: (v: ChannelAppearanceValue) => void }) {
  return <div className="space-y-3">
    <Label>Emoji<Input aria-label="Channel emoji" maxLength={16} value={value.emoji} onChange={e => onChange({ ...value, emoji: e.target.value })} /></Label>
    <Label>Category<Input aria-label="Channel category" maxLength={60} value={value.category} onChange={e => onChange({ ...value, category: e.target.value })} placeholder="Uncategorized" /></Label>
    <div className="flex gap-2">{CHANNEL_COLORS.map(color => <Button key={color} variant="ghost" size="icon" aria-label={`${color} channel color`} title={color} aria-pressed={value.color === color} className={`${channelColorClass(color)} ${value.color === color ? "ring-2 ring-ring" : ""}`} onClick={() => onChange({ ...value, color })}><span className="channel-color-swatch h-4 w-4 rounded-full" /></Button>)}</div>
    <Label>Slowmode (seconds)<Input aria-label="Slowmode seconds" type="number" min={0} max={86400} value={value.slowmode_seconds} onChange={e => onChange({ ...value, slowmode_seconds: Math.max(0, Math.min(86400, Number(e.target.value) || 0)) })} /></Label>
  </div>;
}