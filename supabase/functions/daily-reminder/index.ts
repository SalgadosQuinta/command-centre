// Daily reminder — nudges everyone who holds a float to record their spends.
// Deploy as Edge Function name: daily-reminder, with JWT verification OFF.
// Called once a day by pg_cron (job: brandon-daily-spend-reminder) with header
// x-reminder-secret, checked against the Vault secret "reminder_secret" via
// public.op_check_reminder_secret. Reuses the VAPID secrets of the notify function.
// Body (optional): {"only_user": "<uuid>"} sends to that one person, for testing.
import webpush from "npm:web-push@3.6.7";

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  try {
    const supaUrl = Deno.env.get("SUPABASE_URL")!;
    const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const h = { apikey: svc, Authorization: "Bearer " + svc, "Content-Type": "application/json" };

    const secret = req.headers.get("x-reminder-secret") || "";
    const chk = await fetch(`${supaUrl}/rest/v1/rpc/op_check_reminder_secret`, { method: "POST", headers: h, body: JSON.stringify({ s: secret }) });
    if (!chk.ok || (await chk.json()) !== true) return json({ error: "Not allowed" }, 401);

    // The VAPID secrets were saved as "VAPID_PRIVATE_KE" and with a leading "= " on the values; tidy both.
    const clean = (v?: string) => (v || "").replace(/^\s*=\s*/, "").trim();
    const pub = clean(Deno.env.get("VAPID_PUBLIC_KEY")), priv = clean(Deno.env.get("VAPID_PRIVATE_KEY") || Deno.env.get("VAPID_PRIVATE_KE"));
    if (!pub || !priv) return json({ error: "VAPID secrets not set" }, 500);
    webpush.setVapidDetails(clean(Deno.env.get("VAPID_SUBJECT")) || "mailto:rodney@mullway.com", pub, priv);

    let only = "";
    try { only = ((await req.json()) || {}).only_user || ""; } catch { /* empty body */ }

    // People who hold floats, with their latest ledger entry
    const tr = await fetch(`${supaUrl}/rest/v1/transactions?select=person_id,ledger_owner_id,created_at&order=created_at.desc`, { headers: h });
    const rows: { person_id: string; ledger_owner_id: string; created_at: string }[] = await tr.json();
    const last: Record<string, string> = {};
    for (const r of rows || []) {
      if (r.person_id === r.ledger_owner_id) continue;
      if (!last[r.person_id]) last[r.person_id] = r.created_at;
    }
    const targets = only ? [only] : Object.keys(last);

    let sent = 0;
    for (const uid of targets) {
      const days = last[uid] ? Math.floor((Date.now() - Date.parse(last[uid])) / 86400000) : null;
      const body = "Please record any spends from today, with receipts, so your balance stays up to date." +
        (days === null ? "" : days === 0 ? " Last entry: today." : ` Last entry: ${days} day${days === 1 ? "" : "s"} ago.`);
      const sr = await fetch(`${supaUrl}/rest/v1/push_subscriptions?user_id=eq.${uid}&select=id,subscription`, { headers: h });
      for (const s of (await sr.json()) || []) {
        try {
          await webpush.sendNotification(s.subscription, JSON.stringify({ title: "Spends up to date?", body, url: "./" }));
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) {
            await fetch(`${supaUrl}/rest/v1/push_subscriptions?id=eq.${s.id}`, { method: "DELETE", headers: { ...h, Prefer: "return=minimal" } });
          }
        }
      }
    }
    return json({ ok: true, people: targets.length, sent });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
