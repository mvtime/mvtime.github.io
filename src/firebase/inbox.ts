/**
 * Live onSnapshot listener for the principal's agent inbox (users/{uid}/inbox).
 * Lives and dies with the user-doc listener in firebase/index.
 *
 * @module firebase/inbox
 */
import { collection, limit, onSnapshot, orderBy, query, type Unsubscribe } from "firebase/firestore";
import { normalizeInboxItem } from "@/common/inbox";
import { _status } from "@/common";

const INBOX_LIMIT = 30;

let inboxUnsub: Unsubscribe | null = null;
let inboxUid: string | null = null;
let pushRefreshed = false;

function getDb() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require("./index").db;
}

function getMainStore() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { useMainStore } = require("@/store");
  return useMainStore();
}

/** Listen to the newest inbox items for uid (replaces any listener for another principal). */
export function syncInboxListener(uid: string | undefined): void {
  if (!uid) return;
  if (inboxUnsub && inboxUid === uid) return;
  unsubscribeInbox();
  inboxUid = uid;
  _status.log("📥 Listening to agent inbox");
  inboxUnsub = onSnapshot(
    query(collection(getDb(), "users", uid, "inbox"), orderBy("created_at", "desc"), limit(INBOX_LIMIT)),
    (snapshot) => {
      const store = getMainStore();
      store.inbox = snapshot.docs.map((item) => normalizeInboxItem(item.id, item.data()));
      const pending = store.inbox_pending.length;
      if ("setAppBadge" in navigator) {
        (pending ? navigator.setAppBadge(pending) : navigator.clearAppBadge()).catch(() => {});
      }
      if (!pushRefreshed) {
        pushRefreshed = true;
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        require("./push")
          .refreshPush(uid)
          .catch((err: unknown) => _status.warn("🔔 Couldn't refresh push token", err));
      }
    },
    (err) => {
      // the listener is dead now, so let the next setupSnapshot try again
      inboxUnsub = null;
      inboxUid = null;
      if (err.code == "permission-denied") {
        _status.warn("⚠ Permission denied for inbox snapshot");
      } else {
        _status.error("⚠ Couldn't get inbox snapshot", err);
      }
    }
  );
}

export function unsubscribeInbox(): void {
  if (inboxUnsub) {
    inboxUnsub();
    _status.log("📥 Unsubscribed from agent inbox");
  }
  inboxUnsub = null;
  inboxUid = null;
}
