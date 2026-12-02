/**
 * Unit tests for agent inbox helpers (normalize, expiry, responses, device labels).
 * Run: node --experimental-strip-types scripts/test-inbox.mjs
 */
import {
  buildResponse,
  deviceLabel,
  effectiveStatus,
  escapeHtml,
  isPending,
  normalizeInboxItem,
  relativeTime,
  timeLeft,
  toMillis,
} from "../src/common/inbox.ts";

let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed++;
    console.error("FAIL:", msg);
  } else {
    console.log("ok:", msg);
  }
}

function assertEq(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.error(`FAIL: ${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  } else {
    console.log(`ok: ${label}`);
  }
}

const NOW = Date.UTC(2026, 11, 2, 18, 0, 0);

console.log("--- toMillis ---\n");

assertEq(toMillis(null), null, "null → null");
assertEq(toMillis(1234), 1234, "number passthrough");
assertEq(toMillis({ toMillis: () => 99 }), 99, "Timestamp-like toMillis()");
assertEq(toMillis({ seconds: 10, nanoseconds: 5e6 }), 10005, "{seconds, nanoseconds}");
assertEq(toMillis({ _seconds: 2 }), 2000, "serialized {_seconds}");
assertEq(toMillis("2026-12-02T18:00:00.000Z"), NOW, "ISO string");
assertEq(toMillis("nope"), null, "bad string → null");

console.log("\n--- normalizeInboxItem ---\n");

{
  const item = normalizeInboxItem("a1", {
    kind: "question",
    title: "x".repeat(200),
    agent: { kind: "claude-code", host: "mbp" },
    context: { cwd: "~/code", secret: "drop me" },
    choices: ["Yes", "", 3, "No", "a", "b", "c", "d"],
    task_ref: "phys2~lab4",
    created_at: { seconds: NOW / 1000 },
    expires_at: NOW + 60000,
  });
  assertEq(item.title.length, 140, "title capped at 140");
  assertEq(item.agent, { name: "Claude Code", kind: "claude-code", host: "mbp" }, "agent name from kind");
  assertEq(item.context, { cwd: "~/code" }, "context keeps known keys only");
  assertEq(item.choices, ["Yes", "No", "a", "b", "c", "d"], "choices filtered and capped at 6");
  assertEq(item.allow_text, true, "question allows text by default");
  assertEq(item.status, "pending", "missing status → pending");
  assertEq(item.created_at, NOW, "created_at to ms");
  assertEq(item.task_ref, "phys2~lab4", "task_ref kept");
}
{
  const item = normalizeInboxItem("b", { kind: "weird", task_ref: "nope", priority: "urgent" });
  assertEq(item.kind, "notice", "unknown kind → notice");
  assertEq(item.task_ref, null, "task_ref without ~ dropped");
  assertEq(item.priority, "normal", "unknown priority → normal");
  assertEq(item.agent.name, "Agent", "fallback agent name");
  assertEq(item.choices, null, "no choices → null");
  assert(JSON.parse(JSON.stringify(item)).id === "b", "item survives JSON round trip");
}

console.log("\n--- expiry ---\n");

{
  const item = normalizeInboxItem("c", { kind: "approval", status: "pending", expires_at: NOW + 1000 });
  assert(isPending(item, NOW), "pending before expiry");
  assertEq(effectiveStatus(item, NOW + 1000), "expired", "expired at expires_at");
  assert(!isPending(item, NOW + 5000), "not pending after expiry");
  const notice = normalizeInboxItem("d", { kind: "notice", status: "pending" });
  assert(isPending(notice, NOW + 1e9), "notice without expiry stays pending");
  const done = normalizeInboxItem("e", { kind: "approval", status: "approved", expires_at: NOW - 1 });
  assertEq(effectiveStatus(done, NOW), "approved", "resolved status not overridden by expiry");
}

console.log("\n--- timeLeft / relativeTime ---\n");

assertEq(timeLeft(null, NOW), null, "no expiry → null");
assertEq(timeLeft(NOW - 1, NOW), null, "past expiry → null");
assertEq(timeLeft(NOW + 65000, NOW), "1m 05s", "minutes + padded seconds");
assertEq(timeLeft(NOW + 3 * 3600000 + 12 * 60000, NOW), "3h 12m", "hours + minutes");
assertEq(relativeTime(NOW - 20000, NOW), "just now", "under a minute");
assertEq(relativeTime(NOW - 5 * 60000, NOW), "5m ago", "minutes ago");
assertEq(relativeTime(NOW - 3 * 3600000, NOW), "3h ago", "hours ago");
assertEq(relativeTime(NOW - 30 * 3600000, NOW), "yesterday", "yesterday");
assertEq(relativeTime(null, NOW), "", "missing time → empty");

console.log("\n--- buildResponse ---\n");

{
  const approval = normalizeInboxItem("f", { kind: "approval" });
  assertEq(buildResponse(approval, { decision: "approve" }), { status: "approved", response: { decision: "approve" } }, "approve");
  assertEq(buildResponse(approval, { decision: "deny", note: " not now " }), { status: "denied", response: { decision: "deny", note: "not now" } }, "deny with trimmed note");
  assertEq(buildResponse(approval, { answer: "yes" }), null, "approval needs a decision");
  assertEq(buildResponse(approval, { decision: "deny", note: "n".repeat(3000) }).response.note.length, 2000, "note capped at 2000");

  const question = normalizeInboxItem("g", { kind: "question", choices: ["A", "B"], allow_text: false });
  assertEq(buildResponse(question, { answer: "A" }), { status: "answered", response: { answer: "A" } }, "choice answer");
  assertEq(buildResponse(question, { answer: "C" }), null, "free text rejected when allow_text is false");
  assertEq(buildResponse(question, { answer: "   " }), null, "blank answer rejected");
  const open = normalizeInboxItem("h", { kind: "question" });
  assertEq(buildResponse(open, { answer: "z".repeat(5000) }).response.answer.length, 4000, "answer capped at 4000");

  const notice = normalizeInboxItem("i", { kind: "notice" });
  assertEq(buildResponse(notice), { status: "seen", response: null }, "notice → seen with null response");
}

console.log("\n--- deviceLabel / escapeHtml ---\n");

assertEq(
  deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"),
  "iPhone · Safari",
  "iPhone Safari"
);
assertEq(
  deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"),
  "Mac · Chrome",
  "Mac Chrome"
);
assertEq(
  deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0"),
  "Windows · Edge",
  "Windows Edge"
);
assertEq(
  deviceLabel("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"),
  "Android · Chrome",
  "Android Chrome"
);
assertEq(deviceLabel(""), "Device · Browser", "empty UA");
assertEq(escapeHtml(`<img src=x onerror="a">&'`), "&#60;img src=x onerror=&#34;a&#34;&#62;&#38;&#39;", "escapes HTML");

if (failed) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log("\nAll inbox helper tests passed");
