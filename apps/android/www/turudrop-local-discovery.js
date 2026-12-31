/* Register the native Capacitor LAN discovery plugin for the static HTML app. */
(() => {
  const cap = window.Capacitor;
  if (!cap || typeof cap.registerPlugin !== "function") return;
  const plugin = cap.registerPlugin("TuruDropLocalDiscovery");
  window.TuruDropLocalDiscovery = plugin;
  cap.Plugins = cap.Plugins || {};
  cap.Plugins.TuruDropLocalDiscovery = plugin;
})();
