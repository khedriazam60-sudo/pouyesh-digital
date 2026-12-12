(function () {
  "use strict";
  const ENDPOINT = "https://dudbnqooiapkacflmysr.supabase.co/functions/v1/pouyesh-traffic";
  const API_KEY = "sb_publishable_NP0U2hsoRItZ2JUSQSwv-Q_MuBUy8_U";
  const BOT = /bot|crawler|spider|preview|headless|lighthouse|pagespeed/i;
  if (navigator.doNotTrack === "1" || navigator.webdriver || BOT.test(navigator.userAgent || "")) return;

  const path = location.pathname.slice(0, 500) || "/";
  const makeId = () => {
    if (crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });
  };

  function visitorId() {
    try { let id = localStorage.getItem("pouyesh_visitor_id"); if (!id) { id = makeId(); localStorage.setItem("pouyesh_visitor_id", id); } return id; } catch (_) { return ""; }
  }

  function send(eventType) {
    const params = new URLSearchParams(location.search);
    const payload = {
      action: "track",
      event_id: makeId(),
      event_type: eventType,
      visitor_id: visitorId(),
      page_path: path,
      referrer: document.referrer || "",
      utm_source: params.get("utm_source") || "",
      utm_campaign: params.get("utm_campaign") || ""
    };
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": API_KEY },
      body: JSON.stringify(payload),
      keepalive: true,
      credentials: "omit"
    }).catch(() => {});
  }

  try {
    const key = "pouyesh_viewed:" + path;
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      send("page_view");
    }
  } catch (_) {
    send("page_view");
  }

  document.addEventListener("click", function (event) {
    const link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
    if (!link) return;
    const href = link.getAttribute("href") || "";
    if (/^(tel:|https:\/\/(?:ble\.ir|wa\.me)\/)/i.test(href)) send("contact_click");
  }, { passive: true });
})();