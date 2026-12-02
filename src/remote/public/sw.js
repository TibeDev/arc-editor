self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        if (clients.some((client) => client.visibilityState === "visible")) {
          return;
        }
        return self.registration.showNotification(payload.title || "Arc", {
          body: payload.body || "Chat finished",
          data: { threadId: payload.threadId || "", url: payload.url || "/" },
        });
      }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = data.url || "/";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clients) => {
        for (const client of clients) {
          if (new URL(client.url).origin !== self.location.origin) continue;
          await client.focus();
          if ("navigate" in client) await client.navigate(url);
          return;
        }
        return self.clients.openWindow(url);
      }),
  );
});
