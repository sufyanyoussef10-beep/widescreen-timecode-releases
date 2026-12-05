// Loaded before app.js. If the page fails while it is starting, tell the app, so that a downloaded
// update that does not work is set aside and the last good version opens instead.
window.addEventListener('error', (e) => {
  if (window.__ws && window.__ws.ready) return;
  if (window.wsTC && window.wsTC.failed) window.wsTC.failed(e && e.message ? e.message : 'the page did not start');
});
