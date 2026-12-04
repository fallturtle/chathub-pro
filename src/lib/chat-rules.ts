export type SpaceRole = "owner" | "manager" | "member";

export function canModerateMember(actor: string, target: string, isSelf: boolean) {
  return !isSelf && (actor === "owner" || (actor === "manager" && target === "member"));
}

export function isMuted(until: string | null, now = Date.now()) {
  return until !== null && new Date(until).getTime() > now;
}

export function futureSendTime(value: string, now = Date.now()) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time) || time <= now) throw new Error("Choose a future send time");
  return new Date(time).toISOString();
}