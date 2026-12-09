/**
 * Service Worker: Zwischenspeicher der App (wie bisher) und Benachrichtigungen (Web Push).
 * Wichtig für iOS: Jede Push-Nachricht muss eine sichtbare Meldung zeigen, sonst entzieht Apple das Abo.
 */
import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

interface PushData {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
}
interface WorkerEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface PushEvt extends WorkerEvent {
  data?: { json(): unknown } | null;
}
interface ClickEvt extends WorkerEvent {
  notification: { close(): void; data?: { url?: string } };
}
interface WindowClientLike {
  url: string;
  focus(): Promise<unknown>;
  navigate?(url: string): Promise<unknown>;
}
interface Scope {
  __WB_MANIFEST: { url: string; revision: string | null }[];
  registration: { showNotification(title: string, options?: NotificationOptions): Promise<void> };
  clients: {
    matchAll(opts: { type: "window"; includeUncontrolled: boolean }): Promise<WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
  skipWaiting(): Promise<void>;
  location: { origin: string };
}
// Im Modul gilt dieses `self` (Typ des Service-Worker-Bereichs); der Bau sucht den Text „self.__WB_MANIFEST“
declare const self: Scope & typeof globalThis;

void self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
// API-Adressen nie durch die Startseite ersetzen (Offline-Fallback gilt nur für App-Seiten)
registerRoute(
  new NavigationRoute(createHandlerBoundToURL("/index.html"), { denylist: [/^\/api\//] }),
);

self.addEventListener("push", (e) => {
  const event = e as PushEvt;
  let data: PushData = {};
  try {
    data = (event.data?.json() as PushData | undefined) ?? {};
  } catch {
    data = {};
  }
  // Immer eine Meldung zeigen (iOS-Pflicht), auch wenn der Inhalt nicht lesbar war
  event.waitUntil(
    self.registration.showNotification(data.title || "Cockpit", {
      body: data.body || "Es gibt etwas Neues.",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.tag,
      lang: "de",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  const event = e as ClickEvt;
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => w.url.startsWith(self.location.origin));
      if (open) {
        await open.focus();
        if (open.navigate) await open.navigate(url);
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
