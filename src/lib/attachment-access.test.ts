import { test } from "node:test";
import { strict as assert } from "node:assert";
import { attachmentPath, externalAttachmentUrl } from "./attachment-access";

test("new uploads use their private object path", () => {
  assert.equal(attachmentPath("owner/file.png", ""), "owner/file.png");
});
test("legacy uploads cannot fall back to a public URL", () => {
  assert.equal(attachmentPath(null, "https://files.example/storage/v1/object/public/attachments/owner/file%20one.png"), "owner/file one.png");
});
test("external GIFs stay external and cannot execute page code", () => {
  assert.equal(attachmentPath(null, "https://media.giphy.com/test.gif"), null);
  assert.equal(externalAttachmentUrl("https://media.giphy.com/test.gif"), "https://media.giphy.com/test.gif");
  assert.equal(externalAttachmentUrl("javascript:alert(1)"), null);
});