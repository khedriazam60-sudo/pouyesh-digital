import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BALE_TOKEN = Deno.env.get("BALE_BOT_TOKEN");
const PUBLISHER_SECRET = Deno.env.get("POUYESH_PUBLISHER_SECRET");
const BALE_CHANNEL = Deno.env.get("BALE_CHANNEL") || "@cafenetpouyesh";
const SITE_URL = "https://pouyesh-digital.gerdoo.app/";

const headers = {
  apikey: SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  "Content-Type": "application/json",
};

async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const xa = new Uint8Array(x), ya = new Uint8Array(y);
  let diff = xa.length ^ ya.length;
  for (let i = 0; i < Math.min(xa.length, ya.length); i++) diff |= xa[i] ^ ya[i];
  return diff === 0;
}

const safeText = (value: unknown, max = 900) =>
  typeof value === "string"
    ? value.replace(/[\[\]_*\x60]/g, "").replace(/[\r\n]+/g, " ").trim().slice(0, max)
    : "";

function validHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch { return null; }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
  if (!PUBLISHER_SECRET || !BALE_TOKEN) {
    return Response.json({ error: "publisher_secrets_missing" }, { status: 503 });
  }
  const supplied = req.headers.get("x-publisher-secret") || "";
  if (!(await sameSecret(supplied, PUBLISHER_SECRET))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const queueUrl = new URL(`${SUPABASE_URL}/rest/v1/pouyesh_bale_outbox`);
  queueUrl.searchParams.set("select", "id,announcement_id,attempts,announcement:pouyesh_announcements!inner(title,summary,category,source_name,registration_url,deadline_at,is_active,review_required)");
  queueUrl.searchParams.set("status", "eq.pending");
  queueUrl.searchParams.set("order", "created_at.asc");
  queueUrl.searchParams.set("limit", "5");

  const queueResponse = await fetch(queueUrl, { headers });
  if (!queueResponse.ok) {
    console.error("queue read failed", queueResponse.status, await queueResponse.text());
    return Response.json({ error: "queue_read_failed" }, { status: 502 });
  }

  const queued = await queueResponse.json();
  let sent = 0, skipped = 0, failed = 0;
  for (const item of queued) {
    const claimUrl = new URL(`${SUPABASE_URL}/rest/v1/pouyesh_bale_outbox`);
    claimUrl.searchParams.set("id", `eq.${item.id}`);
    claimUrl.searchParams.set("status", "eq.pending");
    const claim = await fetch(claimUrl, {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify({ status: "sending", updated_at: new Date().toISOString() }),
    });
    if (!claim.ok) { failed++; continue; }
    const claimed = await claim.json();
    if (!Array.isArray(claimed) || claimed.length === 0) continue;

    const a = item.announcement;
    const procurementCategory = ["مناقصات و مزایدات", "مناقصات", "خرید", "مزایده"].includes(a.category);
    const announcementText = (safeText(a.title, 900) + " " + safeText(a.summary, 1200));
    if (procurementCategory && !/(شیراز|استان فارس)/.test(announcementText)) {
      await fetch(claimUrl, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ status: "skipped", updated_at: new Date().toISOString(), last_error: "Procurement item is not clearly located in Shiraz/Fars" }),
      });
      skipped++;
      continue;
    }
    const deadline = a.deadline_at ? new Date(a.deadline_at) : null;
    const isExpired = deadline && deadline.getTime() <= Date.now();
    if (!a.is_active || a.review_required || isExpired) {
      await fetch(claimUrl, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ status: "skipped", updated_at: new Date().toISOString(), last_error: "Announcement inactive, unapproved, or expired" }),
      });
      skipped++;
      continue;
    }

    const sourceUrl = validHttpsUrl(a.registration_url);
    if (!sourceUrl) {
      await fetch(claimUrl, { method: "PATCH", headers, body: JSON.stringify({ status: "failed", last_error: "Invalid source URL", updated_at: new Date().toISOString() }) });
      failed++;
      continue;
    }

    const siteLink = new URL(SITE_URL);
    siteLink.searchParams.set("utm_source", "bale");
    siteLink.searchParams.set("utm_campaign", "announcements");
    siteLink.hash = "announcements";

    const parts = [
      "📢 اطلاعیه جدید | کافی‌نت پویش",
      "",
      safeText(a.title, 450),
      a.category ? `دسته‌بندی: ${safeText(a.category, 100)}` : "",
      safeText(a.summary, 950),
      deadline ? `مهلت: ${deadline.toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran" })}` : "",
      a.source_name ? `منبع: ${safeText(a.source_name, 120)}` : "",
      "",
      `لینک منبع رسمی: ${sourceUrl}`,
      `مشاهده در سایت پویش: ${siteLink.toString()}`,
    ].filter(Boolean);
    const message = parts.join("\n").slice(0, 4000);

    try {
      const baleResponse = await fetch(`https://tapi.bale.ai/bot${BALE_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: BALE_CHANNEL, text: message, disable_web_page_preview: false }),
      });
      const baleData = await baleResponse.json();
      if (!baleResponse.ok || baleData.ok !== true) {
        const errorText = safeText(baleData.description || `HTTP ${baleResponse.status}`, 300);
        await fetch(claimUrl, {
          method: "PATCH",
          headers,
          body: JSON.stringify({
            status: (item.attempts || 0) + 1 >= 3 ? "failed" : "pending",
            attempts: (item.attempts || 0) + 1,
            last_error: errorText,
            updated_at: new Date().toISOString(),
          }),
        });
        failed++;
        continue;
      }

      await fetch(claimUrl, {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          status: "sent",
          attempts: (item.attempts || 0) + 1,
          bale_message_id: baleData.result?.message_id ?? null,
          sent_at: new Date().toISOString(),
          last_error: null,
          updated_at: new Date().toISOString(),
        }),
      });
      sent++;
    } catch (error) {
      await fetch(claimUrl, {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          status: (item.attempts || 0) + 1 >= 3 ? "failed" : "pending",
          attempts: (item.attempts || 0) + 1,
          last_error: safeText(String(error), 300),
          updated_at: new Date().toISOString(),
        }),
      });
      failed++;
    }
  }

  return Response.json({ ok: true, processed: queued.length, sent, skipped, failed });
});
