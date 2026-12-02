/**
 * Web push for the agent inbox: FCM token per device, saved to users/{uid}/push_tokens/{token}.
 * The service worker (public/inbox-sw.js) shows the notifications.
 *
 * @module firebase/push
 */
import { getMessaging, getToken, isSupported } from "firebase/messaging";
import { collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { Toast } from "@svonk/util";
import { deviceLabel, escapeHtml } from "@/common/inbox";
import { _status } from "@/common";
import router from "@/router";
import { app, db } from "./index";

export type PushSupport = "supported" | "unsupported" | "install" | "denied";

export interface PushDevice {
  token: string;
  device: string;
  platform: string;
  enabled: boolean;
  last_seen_at: number | null;
}

const TOKEN_KEY = `${process.env.VUE_APP_BRAND_NAME_SHORT}_push_token`;

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

function isAppleMobile(): boolean {
  // iPadOS reports a Mac user agent
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

function isSafari(): boolean {
  return /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Android/.test(navigator.userAgent);
}

/** Can this device receive pushes right now (iOS only allows it from the home-screen app)? */
export async function pushSupport(): Promise<PushSupport> {
  if (isAppleMobile() && !isStandalone()) return "install";
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return "unsupported";
  if (!(await isSupported().catch(() => false))) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return "supported";
}

/** The token this device registered with, if push is on here. */
export function currentPushToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch (err) {
    return null;
  }
}

async function workerRegistration(): Promise<ServiceWorkerRegistration> {
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
  ]);
  if (!registration) throw "the app's service worker isn't running (try the installed app)";
  return registration;
}

/** Ask for permission, get an FCM token for this device, and save it under the principal. */
export async function enablePush(uid: string): Promise<string> {
  const support = await pushSupport();
  if (support === "install") throw "add the app to your Home Screen first";
  if (support === "unsupported") throw "this browser doesn't support push notifications";
  if (!process.env.FIREBASE_vapidKey) throw "push isn't configured for this site yet";
  if ((await Notification.requestPermission()) !== "granted") throw "notification permission denied";
  const token = await getToken(getMessaging(app), {
    vapidKey: process.env.FIREBASE_vapidKey,
    serviceWorkerRegistration: await workerRegistration(),
  });
  await setDoc(
    doc(db, "users", uid, "push_tokens", token),
    {
      token,
      device: deviceLabel(navigator.userAgent),
      platform: isAppleMobile() ? "ios" : isSafari() ? "safari" : isStandalone() ? "pwa" : "browser",
      created_at: serverTimestamp(),
      last_seen_at: serverTimestamp(),
      enabled: true,
    },
    { merge: true }
  );
  window.localStorage.setItem(TOKEN_KEY, token);
  _status.log("🔔 Push enabled on this device");
  return token;
}

/** Forget a device's token (and unsubscribe this browser when it's the current one). */
export async function removePushDevice(uid: string, token: string): Promise<void> {
  await deleteDoc(doc(db, "users", uid, "push_tokens", token));
  if (token === currentPushToken()) {
    window.localStorage.removeItem(TOKEN_KEY);
    // deleteToken() would register firebase's own worker, so drop the subscription directly
    const registration = await navigator.serviceWorker?.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    await subscription?.unsubscribe().catch((err) => _status.warn("🔔 Couldn't unsubscribe from push", err));
    _status.log("🔔 Push disabled on this device");
  }
}

/** Keep this device's token fresh (FCM rotates them) and remember it after the app clears storage. */
export async function refreshPush(uid: string): Promise<void> {
  if (!("Notification" in window) || Notification.permission !== "granted" || !process.env.FIREBASE_vapidKey) return;
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration || !(await registration.pushManager.getSubscription())) return;
  const token = await getToken(getMessaging(app), {
    vapidKey: process.env.FIREBASE_vapidKey,
    serviceWorkerRegistration: registration,
  });
  const previous = currentPushToken();
  const token_ref = doc(db, "users", uid, "push_tokens", token);
  if (previous && previous != token) {
    await deleteDoc(doc(db, "users", uid, "push_tokens", previous));
    await enablePush(uid);
  } else if ((await getDoc(token_ref)).exists()) {
    await updateDoc(token_ref, { last_seen_at: serverTimestamp() });
    window.localStorage.setItem(TOKEN_KEY, token);
  }
}

export async function listPushDevices(uid: string): Promise<PushDevice[]> {
  const snapshot = await getDocs(query(collection(db, "users", uid, "push_tokens"), orderBy("created_at", "desc")));
  return snapshot.docs.map((entry) => {
    const data = entry.data();
    return {
      token: entry.id,
      device: data.device || "Unknown device",
      platform: data.platform || "",
      enabled: data.enabled !== false,
      last_seen_at: data.last_seen_at?.toMillis ? data.last_seen_at.toMillis() : null,
    };
  });
}

/** While the app is focused the service worker hands pushes over instead of notifying. */
export function listenForInboxPush(): void {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (event) => {
    const data = event.data || {};
    if (data.type == "inbox_open") router.push(data.url);
    if (data.type != "inbox") return;
    const agent = escapeHtml(data.agent || "An agent");
    const ask = data.kind == "approval" ? "needs your approval" : data.kind == "question" ? "has a question" : "sent a notice";
    new Toast(`${agent} ${ask}`, "default", 3500, require("@svonk/util/assets/info-icon.svg"));
  });
}
