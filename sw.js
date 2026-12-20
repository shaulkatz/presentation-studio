/* Presentation Studio service worker: build-outcome
   notifications only. It caches nothing, so the studio can
   never be served stale from here; the companion and the
   cache-buster in index.html own freshness. Registered only
   in a secure context (https or localhost) by js/remote.js.
   On the plain-http home-network address iOS does not allow
   system notifications at all, and this file simply never
   registers there. */
"use strict";

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

/* Future Web Push payloads ({title, body, tag, url}) land
   here unchanged; today notifications are shown locally by
   the page through registration.showNotification. */
self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (e) {
    try { data = { body: event.data.text() }; } catch (e2) {}
  }
  event.waitUntil(self.registration.showNotification(
    data.title || "סטודיו מצגות", {
      body: data.body || "",
      tag: data.tag || "presentation-studio-build",
      icon: "icon.svg",
      badge: "icon.svg",
      dir: "rtl",
      lang: "he",
      data: { url: data.url || "./" }
    }));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = (event.notification.data &&
    event.notification.data.url) || "./";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true })
      .then(function (clients) {
        for (var i = 0; i < clients.length; i++) {
          if ("focus" in clients[i]) return clients[i].focus();
        }
        if (self.clients.openWindow)
          return self.clients.openWindow(target);
        return null;
      }));
});
