import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGINS = new Set([
  "https://pouyesh-digital.gerdoo.app",
]);

const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://pouyesh-digital.gerdoo.app",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json; charset=utf-8" },
  });

const clean = (value: unknown, max = 500): string | null =>
  typeof value === "string" ? value.trim().slice(0, max) || null : null;

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return json({ error: "origin_not_allowed" }, 403, origin);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400, origin);
  }

  if (body.action === "public_stats") {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/traffic_events?select=id&event_type=eq.page_view`,
      {
        method: "GET",
        headers: {
          apikey: SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
          Prefer: "count=exact",
          Range: "0-0",
        },
      },
    );
    if (!response.ok) {
      console.error("public traffic count failed", response.status, await response.text());
      return json({ error: "stats_unavailable" }, 502, origin);
    }
    const contentRange = response.headers.get("content-range") || "";
    const total = Number(contentRange.split("/").pop());
    if (!Number.isFinite(total)) return json({ error: "stats_unavailable" }, 502, origin);
    return new Response(JSON.stringify({ total_page_views: total }), {
      status: 200,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60" },
    });
  }

  if (body.action === "track") {
    const eventId = clean(body.event_id, 36);
    const eventType = body.event_type;
    const pagePath = clean(body.page_path, 500);
    if (!eventId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) {
      return json({ error: "invalid_event_id" }, 400, origin);
    }
    if (eventType !== "page_view" && eventType !== "contact_click") {
      return json({ error: "invalid_event_type" }, 400, origin);
    }
    if (!pagePath || !pagePath.startsWith("/") || pagePath.startsWith("//")) {
      return json({ error: "invalid_page_path" }, 400, origin);
    }

    let referrerHost: string | null = null;
    const referrer = clean(body.referrer, 1000);
    if (referrer) {
      try {
        const parsed = new URL(referrer);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") referrerHost = parsed.hostname.slice(0, 253);
      } catch { /* ignore malformed referrers */ }
    }

    const record = {
      event_id: eventId,
      event_type: eventType,
      page_path: pagePath,
      referrer_host: referrerHost,
      utm_source: clean(body.utm_source, 100),
      utm_campaign: clean(body.utm_campaign, 100),
    };

    const response = await fetch(`${SUPABASE_URL}/rest/v1/traffic_events`, {
      method: "POST",
      headers: {
        apikey: SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates,return=minimal",
      },
      body: JSON.stringify(record),
    });
    if (!response.ok) {
      console.error("traffic insert failed", response.status, await response.text());
      return json({ error: "tracking_unavailable" }, 502, origin);
    }
    return json({ ok: true }, 202, origin);
  }

  if (body.action === "stats") {
    const authorization = req.headers.get("authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token || token === authorization) return json({ error: "unauthorized" }, 401, origin);

    const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!userResponse.ok) return json({ error: "unauthorized" }, 401, origin);
    const user = await userResponse.json();

    const adminResponse = await fetch(
      `${SUPABASE_URL}/rest/v1/pouyesh_admins?user_id=eq.${encodeURIComponent(user.id)}&select=user_id&limit=1`,
      { headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` } },
    );
    if (!adminResponse.ok) return json({ error: "admin_check_failed" }, 502, origin);
    const admins = await adminResponse.json();
    if (!Array.isArray(admins) || admins.length === 0) return json({ error: "forbidden" }, 403, origin);

    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const eventsResponse = await fetch(
      `${SUPABASE_URL}/rest/v1/traffic_events?select=event_type,page_path,referrer_host,utm_source,created_at&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=10000`,
      { headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` } },
    );
    if (!eventsResponse.ok) return json({ error: "stats_unavailable" }, 502, origin);
    const events = await eventsResponse.json();

    const days = new Map<string, number>();
    const pages = new Map<string, number>();
    const sources = new Map<string, number>();
    let pageViews = 0;
    let contactClicks = 0;
    for (const event of events) {
      if (event.event_type === "page_view") {
        pageViews++;
        const day = new Date(event.created_at).toISOString().slice(0, 10);
        days.set(day, (days.get(day) || 0) + 1);
        pages.set(event.page_path, (pages.get(event.page_path) || 0) + 1);
        const source = event.utm_source || event.referrer_host || "ورود مستقیم";
        sources.set(source, (sources.get(source) || 0) + 1);
      } else if (event.event_type === "contact_click") {
        contactClicks++;
      }
    }
    const sortMap = (map: Map<string, number>) =>
      [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([label, count]) => ({ label, count }));
    const daily = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, count]) => ({ date, count }));
    return json({
      period_days: 30,
      page_views: pageViews,
      contact_clicks: contactClicks,
      top_pages: sortMap(pages),
      top_sources: sortMap(sources),
      daily,
      updated_at: new Date().toISOString(),
    }, 200, origin);
  }

  return json({ error: "unknown_action" }, 400, origin);
});
