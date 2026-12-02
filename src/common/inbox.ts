/**
 * Agent inbox helpers (approvals / questions / notices from users/{uid}/inbox).
 * Pure leaf module (no Firebase / Vue) so node tests can load it directly.
 *
 * @module common/inbox
 */

export type InboxKind = "approval" | "question" | "notice";
export type InboxStatus = "pending" | "approved" | "denied" | "answered" | "expired" | "cancelled" | "seen";

export interface InboxAgent {
  name: string;
  kind: string;
  host?: string;
  session?: string;
}

export interface InboxContext {
  cwd?: string;
  project?: string;
  tool?: string;
  command?: string;
}

export interface InboxResponse {
  decision?: "approve" | "deny";
  answer?: string;
  note?: string;
}

export interface InboxItem {
  id: string;
  kind: InboxKind;
  title: string;
  body: string | null;
  agent: InboxAgent;
  context: InboxContext | null;
  choices: string[] | null;
  allow_text: boolean;
  task_ref: string | null;
  priority: "normal" | "high";
  status: InboxStatus;
  response: InboxResponse | null;
  responded_via: "app" | "notification" | null;
  responded_at: number | null;
  created_at: number | null;
  expires_at: number | null;
}

const KINDS: InboxKind[] = ["approval", "question", "notice"];
const STATUSES: InboxStatus[] = ["pending", "approved", "denied", "answered", "expired", "cancelled", "seen"];
const AGENT_NAMES: Record<string, string> = {
  "claude-code": "Claude Code",
  openclaw: "OpenClaw",
  planner: "Planner",
  cli: "Terminal",
};

/** Firestore Timestamp, {seconds}, Date, ISO string or ms → ms (null when unreadable). */
export function toMillis(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof value === "object") {
    const ts = value as { toMillis?: () => number; seconds?: number; _seconds?: number; nanoseconds?: number };
    if (typeof ts.toMillis === "function") return ts.toMillis();
    const seconds = typeof ts.seconds === "number" ? ts.seconds : ts._seconds;
    if (typeof seconds === "number") return seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
  }
  return null;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/** Shape a raw inbox doc into a plain, serializable item (safe for the persisted store). */
export function normalizeInboxItem(id: string, raw: unknown): InboxItem {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const kind: InboxKind = KINDS.includes(data.kind) ? data.kind : "notice";
  const agent = data.agent && typeof data.agent === "object" ? data.agent : {};
  const context = data.context && typeof data.context === "object" ? data.context : null;
  const choices = Array.isArray(data.choices)
    ? data.choices.filter((choice: unknown) => typeof choice === "string" && choice.trim()).slice(0, 6)
    : [];
  return {
    id,
    kind,
    title: text(data.title, 140) || "Untitled request",
    body: text(data.body, 8000) || null,
    agent: {
      name: text(agent.name, 80) || agentName(agent.kind),
      kind: text(agent.kind, 40) || "agent",
      ...(agent.host ? { host: text(agent.host, 120) } : {}),
      ...(agent.session ? { session: text(agent.session, 120) } : {}),
    },
    context: context
      ? (["cwd", "project", "tool", "command"] as const).reduce((acc, key) => {
          if (context[key]) acc[key] = text(context[key], 2000);
          return acc;
        }, {} as InboxContext)
      : null,
    choices: choices.length ? choices : null,
    allow_text: kind === "question" ? data.allow_text !== false : false,
    task_ref: typeof data.task_ref === "string" && data.task_ref.includes("~") ? data.task_ref : null,
    priority: data.priority === "high" ? "high" : "normal",
    status: STATUSES.includes(data.status) ? data.status : "pending",
    response: data.response && typeof data.response === "object" ? data.response : null,
    responded_via: data.responded_via === "app" || data.responded_via === "notification" ? data.responded_via : null,
    responded_at: toMillis(data.responded_at),
    created_at: toMillis(data.created_at),
    expires_at: toMillis(data.expires_at),
  };
}

/** Display name for an agent kind when the agent didn't send one. */
export function agentName(kind: unknown): string {
  return (typeof kind === "string" && AGENT_NAMES[kind]) || "Agent";
}

/** Status with expiry applied locally (the server marks it lazily). */
export function effectiveStatus(item: InboxItem, now: number = Date.now()): InboxStatus {
  if (item.status === "pending" && item.expires_at && item.expires_at <= now) return "expired";
  return item.status;
}

export function isPending(item: InboxItem, now: number = Date.now()): boolean {
  return effectiveStatus(item, now) === "pending";
}

/** "just now", "5m ago", "3h ago", "yesterday", or a short date. */
export function relativeTime(ms: number | null, now: number = Date.now()): string {
  if (!ms) return "";
  const diff = Math.max(0, now - ms);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  if (hours < 48) return "yesterday";
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Countdown until expiry ("4m 05s", "1h 12m"), or null once expired / without expiry. */
export function timeLeft(expires_at: number | null, now: number = Date.now()): string | null {
  if (!expires_at) return null;
  const diff = expires_at - now;
  if (diff <= 0) return null;
  const seconds = Math.floor(diff / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}

/** Short status word for resolved items. */
export function statusText(status: InboxStatus): string {
  return {
    pending: "Waiting",
    approved: "Approved",
    denied: "Denied",
    answered: "Answered",
    expired: "Expired",
    cancelled: "Cancelled",
    seen: "Seen",
  }[status];
}

/**
 * Status + response for a client update, matching the rules
 * (approval → approved/denied, question → answered, notice → seen). Null when invalid.
 */
export function buildResponse(
  item: InboxItem,
  input: InboxResponse = {}
): { status: InboxStatus; response: InboxResponse | null } | null {
  const note = (input.note || "").trim().slice(0, 2000);
  if (item.kind === "approval") {
    if (input.decision !== "approve" && input.decision !== "deny") return null;
    return {
      status: input.decision === "approve" ? "approved" : "denied",
      response: { decision: input.decision, ...(note ? { note } : {}) },
    };
  }
  if (item.kind === "question") {
    const answer = (input.answer || "").trim();
    if (!answer) return null;
    if (!item.allow_text && !(item.choices || []).includes(answer)) return null;
    return { status: "answered", response: { answer: answer.slice(0, 4000) } };
  }
  return { status: "seen", response: null };
}

/** Escape untrusted agent text before it goes into a Toast (which renders HTML). */
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

const DEVICES: [RegExp, string][] = [
  [/iPad/, "iPad"],
  [/iPhone|iPod/, "iPhone"],
  [/Android/, "Android"],
  [/CrOS/, "Chromebook"],
  [/Mac OS X|Macintosh/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];
const BROWSERS: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/OPR\//, "Opera"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Chrome|CriOS/, "Chrome"],
  [/Safari/, "Safari"],
];

/** Friendly device label from a user agent, e.g. "iPhone · Safari" or "Mac · Chrome". */
export function deviceLabel(ua: string = ""): string {
  const device = DEVICES.find(([pattern]) => pattern.test(ua))?.[1] || "Device";
  const browser = BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] || "Browser";
  return `${device} · ${browser}`;
}

const SAFE_TAGS = [
  "A", "B", "BLOCKQUOTE", "BR", "CODE", "DEL", "EM", "H1", "H2", "H3", "H4", "H5", "H6", "HR", "I",
  "LI", "OL", "P", "PRE", "S", "STRONG", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "UL",
];

/** Strip markdown output from agents down to plain formatting (showdown passes raw HTML through). */
export function cleanHtml(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content.querySelectorAll("*").forEach((el) => {
    if (!SAFE_TAGS.includes(el.tagName)) return el.replaceWith(el.textContent || "");
    for (const attr of [...el.attributes]) {
      if (el.tagName != "A" || attr.name != "href" || !/^(https?:|mailto:)/i.test(attr.value.trim())) {
        el.removeAttribute(attr.name);
      }
    }
    if (el.tagName == "A") {
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer");
    }
  });
  return template.innerHTML;
}
