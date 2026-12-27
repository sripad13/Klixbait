// Only for alerts. The push itself is empty; what happened is fetched here with the owner's sign-in, so no push service ever sees it.
self.addEventListener("push", e => e.waitUntil((async () => {
  const show = (title, body, tag) => self.registration.showNotification(title, { body, tag, icon: "/icon-192.png" });
  let list; try { const r = await fetch("/api/push/latest", { cache: "no-store" }); if (r.ok) list = await r.json(); } catch { /* offline */ }
  if (!list) return show("Something stands out on your site", "Open Kliqbaits and sign in to see what.", "signed-out");
  if (!list.length) return show("Alerts are on", "This is how Kliqbaits will tell you when something stands out.", "hello");
  await Promise.all(list.map(a => show(a.title, a.detail, a.id)));
})()));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => { const open = (await self.clients.matchAll({ type: "window" }))[0]; if (!open) return self.clients.openWindow("/#health"); await open.focus(); return open.navigate("/#health"); })());
});
