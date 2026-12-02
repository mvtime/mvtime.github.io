/* agent inbox push handling, imported by the workbox service worker */

const INBOX_ICON = "/img/icons/android-chrome-192x192.png";
const INBOX_BADGE = "/img/icons/apple-touch-icon-60x60.png";

function inbox_actions(data) {
  if (data.kind == "approval") {
    return [
      { action: "approve", title: "Approve" },
      { action: "deny", title: "Deny" },
    ];
  }
  if (data.kind == "question" && data.choices) {
    try {
      return JSON.parse(data.choices)
        .slice(0, 2)
        .map((choice, i) => ({ action: `choice_${i}`, title: choice }));
    } catch (err) {
      return [];
    }
  }
  return [];
}

async function update_badge() {
  if (!("setAppBadge" in navigator)) return;
  const open = await self.registration.getNotifications();
  const count = open.filter((n) => n.data && n.data.type == "inbox").length;
  await (count ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => {});
}

async function close_tag(tag) {
  const open = await self.registration.getNotifications({ tag });
  open.forEach((n) => n.close());
  await update_badge();
}

async function show_inbox(data) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const focused = windows.find((client) => client.focused);
  // a focused app shows its own toast; Safari (iOS, iPadOS, macOS) revokes push if we skip a notification
  const safari = /AppleWebKit/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent);
  if (focused && !safari) {
    focused.postMessage(data);
    return;
  }
  const ask = { approval: "needs your approval", question: "has a question" }[data.kind] || "sent a notice";
  await self.registration.showNotification(data.title || "New request", {
    body: [`${data.agent || "Your agent"} ${ask}`, data.body].filter(Boolean).join("\n"),
    tag: data.id,
    renotify: true,
    requireInteraction: data.kind == "approval" || data.priority == "high",
    icon: INBOX_ICON,
    badge: INBOX_BADGE,
    actions: inbox_actions(data),
    timestamp: Date.now(),
    data,
  });
  await update_badge();
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    const payload = event.data ? event.data.json() : {};
    data = payload.data || payload;
  } catch (err) {
    return;
  }
  if (data.type == "inbox") {
    event.waitUntil(show_inbox(data));
  } else if (data.type == "inbox_resolved") {
    event.waitUntil(close_tag(data.id));
  }
});

async function respond_inbox(data, action) {
  const body = { uid: data.uid, id: data.id, token: data.token };
  if (action == "approve" || action == "deny") {
    body.decision = action;
  } else {
    body.answer = JSON.parse(data.choices)[Number(action.split("_")[1])];
  }
  let title = action == "approve" ? "Approved" : action == "deny" ? "Denied" : `Answered "${body.answer}"`;
  try {
    const response = await fetch(`${data.api}/api/v1/inbox/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status == 409) title = "Already answered";
    else if (response.status == 410) title = "That request expired";
    else if (!response.ok) throw response.status;
  } catch (err) {
    title = "Couldn't send that, open the app to respond";
  }
  await self.registration.showNotification(title, {
    body: data.title,
    tag: data.id,
    silent: true,
    icon: INBOX_ICON,
    badge: INBOX_BADGE,
    data: { type: "inbox_done", url: data.url },
  });
  await update_badge();
}

async function open_url(url) {
  const target = new URL(url || "/portal", self.location.origin).href;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const existing = windows.find((client) => client.url.startsWith(self.location.origin));
  if (existing) {
    existing.postMessage({ type: "inbox_open", url: url || "/portal" });
    return existing.focus();
  }
  return self.clients.openWindow(target);
}

self.addEventListener("notificationclick", (event) => {
  const data = event.notification.data || {};
  event.notification.close();
  if (data.type == "inbox" && event.action) {
    event.waitUntil(respond_inbox(data, event.action));
  } else {
    event.waitUntil(open_url(data.url).then(update_badge));
  }
});
