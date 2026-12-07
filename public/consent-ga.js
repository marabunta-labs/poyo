/* Cookie banner + Google Analytics 4 for static sites.
 * Usage: <script src="/consent-ga.js" defer data-ga-id="G-XXXXXXXXXX" data-privacy="/privacy.html"></script>
 * With an empty data-ga-id nothing runs. GA4 only loads after the visitor accepts. */
(function () {
  var script = document.currentScript;
  var GA_ID = script && script.getAttribute("data-ga-id");
  if (!GA_ID) return;
  var PRIVACY = script.getAttribute("data-privacy") || "/privacy";
  var KEY = "ga-consent";
  var TEXT = {
    es: {
      label: "Aviso de cookies",
      message: "Usamos Google Analytics para entender cómo se usa esta web y mejorarla. Solo se activa si lo aceptas.",
      more: "Más información",
      accept: "Aceptar",
      reject: "Rechazar"
    },
    en: {
      label: "Cookie notice",
      message: "We use Google Analytics to understand how this site is used and improve it. It only runs if you accept.",
      more: "Learn more",
      accept: "Accept",
      reject: "Reject"
    }
  };
  var banner = null;

  function read() {
    try { return window.localStorage.getItem(KEY) || ""; } catch (e) { return ""; }
  }
  function write(value) {
    try { window.localStorage.setItem(KEY, value); } catch (e) { /* choice lasts for this page view only */ }
  }

  function loadGA() {
    if (window.__gaLoaded) return;
    window.__gaLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("consent", "default", {
      ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted"
    });
    window.gtag("js", new Date());
    window.gtag("config", GA_ID);
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GA_ID);
    document.head.appendChild(s);
  }

  function stopGA() {
    window["ga-disable-" + GA_ID] = true;
    if (window.gtag) window.gtag("consent", "update", { analytics_storage: "denied" });
    document.cookie.split(";").forEach(function (c) {
      var name = c.split("=")[0].trim();
      if (name === "_ga" || name.indexOf("_ga_") === 0) {
        document.cookie = name + "=; Max-Age=0; path=/";
        document.cookie = name + "=; Max-Age=0; path=/; domain=" + location.hostname;
      }
    });
  }

  function hide() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  function decide(value) {
    write(value);
    hide();
    if (value === "granted") loadGA(); else stopGA();
  }

  function btn(label, value) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = "padding:8px 18px;border-radius:8px;border:1px solid #a1a1aa;background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer";
    b.addEventListener("click", function () { decide(value); });
    return b;
  }

  function show() {
    if (banner) return;
    var lang = (document.documentElement.lang || "").toLowerCase().indexOf("es") === 0 ? "es" : "en";
    var t = TEXT[lang];
    banner = document.createElement("div");
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", t.label);
    banner.setAttribute("aria-live", "polite");
    banner.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483000;max-width:720px;margin:0 auto;padding:14px 16px;border-radius:12px;background:rgba(17,17,20,.97);color:#f4f4f5;box-shadow:0 8px 30px rgba(0,0,0,.45);font:14px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;display:flex;flex-wrap:wrap;align-items:center;gap:12px";
    var p = document.createElement("p");
    p.style.cssText = "margin:0;flex:1 1 260px";
    p.appendChild(document.createTextNode(t.message + " "));
    var a = document.createElement("a");
    a.href = PRIVACY;
    a.textContent = t.more;
    a.style.cssText = "color:inherit;text-decoration:underline";
    p.appendChild(a);
    var actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px";
    actions.appendChild(btn(t.reject, "denied"));
    actions.appendChild(btn(t.accept, "granted"));
    banner.appendChild(p);
    banner.appendChild(actions);
    document.body.appendChild(banner);
  }

  window.openCookieSettings = show;

  var saved = read();
  if (saved === "granted") loadGA();
  else if (saved !== "denied") show();
})();
