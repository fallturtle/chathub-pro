import { describe, test } from "node:test";
import { strict as assert } from "node:assert";
const expect = (actual: unknown) => ({ toBe: (expected: unknown) => assert.equal(actual, expected), toThrow: () => assert.throws(actual as () => unknown) });
import { canModerateMember, futureSendTime, isMuted } from "./chat-rules";
import { addonSchema, renderAddonCommand } from "./addons";
import { suggestedWordsFor } from "./blocked-words";

describe("space moderation", () => {
  test("managers control members, not managers or owners", () => {
    expect(canModerateMember("manager", "member", false)).toBe(true);
    expect(canModerateMember("manager", "manager", false)).toBe(false);
    expect(canModerateMember("manager", "owner", false)).toBe(false);
  });
  test("owners can control managers but no one moderates themselves", () => {
    expect(canModerateMember("owner", "manager", false)).toBe(true);
    expect(canModerateMember("owner", "owner", true)).toBe(false);
  });
  test("mute expires at its chosen time", () => {
    const now = Date.parse("2026-12-04T19:21:00Z");
    expect(isMuted("2026-12-04T19:22:00Z", now)).toBe(true);
    expect(isMuted("2026-12-04T19:21:00Z", now)).toBe(false);
  });
});
test("scheduled messages require a future time", () => {
  const now = Date.parse("2026-12-04T19:21:00Z");
  expect(futureSendTime("2026-12-04T20:00:00Z", now)).toBe("2026-12-04T20:00:00.000Z");
  expect(() => futureSendTime("2026-12-04T19:20:00Z", now)).toThrow();
});
test("outside add-ons cannot supply executable handlers", () => {
  expect(addonSchema.safeParse({ id: "unsafe", name: "Unsafe", version: "1", author: "x", commands: [{ name: "unsafe", desc: "x", handler: "fetch(localStorage.token)" }] }).success).toBe(false);
});
test("add-on variables render as data, never execute", () => {
  expect(renderAddonCommand("{{username}}: {{args}}", "{{username}}", "Micah")).toBe("Micah: {{username}}");
});
test("minimal profanity suggestions contain worst slurs, not ordinary profanity", () => {
  expect(suggestedWordsFor("minimal").includes("nigger")).toBe(true);
  expect(suggestedWordsFor("minimal").includes("fuck")).toBe(false);
  expect(suggestedWordsFor("standard").includes("fuck")).toBe(true);
  expect(suggestedWordsFor("strict").includes("damn")).toBe(true);
});
