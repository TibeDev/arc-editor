import { invoke } from "../lib/transport";

export type PushAvailability =
  | "unsupported"
  | "denied"
  | "subscribed"
  | "available";

export function pushSupported(): boolean {
  return (
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function base64UrlToBytes(value: string): Uint8Array {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
}

function bytesToBase64Url(value: ArrayBuffer | null): string {
  if (!value) return "";
  const bytes = new Uint8Array(value);
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function registerWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  return navigator.serviceWorker.register("/sw.js");
}

export async function pushAvailability(): Promise<PushAvailability> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return "available";
  const subscription = await registration.pushManager.getSubscription();
  return subscription ? "subscribed" : "available";
}

export async function enablePush(): Promise<void> {
  const registration = await registerWorker();
  if (!registration) throw new Error("Push notifications need a secure context.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was denied.");
  const active = await navigator.serviceWorker.ready;
  const { publicKey } = await invoke<{ publicKey: string }>("push_vapid_public");
  const subscription = await active.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64UrlToBytes(publicKey),
  });
  const keys = subscription.toJSON().keys ?? {};
  await invoke<void>("push_web_subscribe", {
    endpoint: subscription.endpoint,
    p256dh: keys.p256dh ?? bytesToBase64Url(subscription.getKey("p256dh")),
    auth: keys.auth ?? bytesToBase64Url(subscription.getKey("auth")),
  });
}

export async function disablePush(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await invoke<void>("push_web_unsubscribe", {
    endpoint: subscription.endpoint,
  });
  await subscription.unsubscribe();
}
