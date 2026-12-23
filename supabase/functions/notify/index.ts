// GET: 알람용 공개키. POST(예약 실행): 때가 된 소모품을 휴대폰·PC로 알림
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.86.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const cfg = async (k: string, v?: string) => (await sb.rpc("srv_config", v ? { p_k: k, p_v: v } : { p_k: k })).data as string | null;
  let keys = JSON.parse((await cfg("vapid")) ?? "null");
  if (!keys) keys = JSON.parse((await cfg("vapid", JSON.stringify(webpush.generateVAPIDKeys())))!);
  if (req.method === "GET") return json({ publicKey: keys.publicKey });
  webpush.setVapidDetails("https://m9908049.github.io/my-car-log/", keys.publicKey, keys.privateKey);
  const send = async (owner: string, payload: unknown) => {
    const { data: subs } = await sb.from("push_subs").select("endpoint,p256dh,auth").eq("owner", owner);
    let ok = 0;
    for (const s of subs ?? []) {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 86400, urgency: "high" }); ok++; }
      catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await sb.from("push_subs").delete().eq("owner", owner).eq("endpoint", s.endpoint); else console.error("push", c); }
    }
    return ok;
  };
  if (req.headers.get("x-cron-key") !== (await cfg("cron_key"))) {
    // 로그인한 사람이 누른 '시험 알람'은 본인 기기에만
    const { data } = await sb.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
    if (!data?.user) return json({ error: "auth" }, 401);
    return json({ sent: await send(data.user.id, { title: "내 차 정비일지", body: "알람이 잘 도착했어요. 교환할 때가 되면 이렇게 알려 드려요.", url: "./#home", tag: "test" }) });
  }
  const { data: rows, error } = await sb.rpc("srv_due");
  if (error) return json({ error: error.message }, 500);
  type R = { owner: string; car: string; car_name: string; item: string; name: string; kind: string };
  const g = new Map<string, R[]>();
  for (const r of (rows ?? []) as R[]) { const k = r.owner + "|" + r.car; g.set(k, [...(g.get(k) ?? []), r]); }
  let sent = 0;
  for (const a of g.values()) {
    const n = a.slice(0, 3).map((x) => x.name).join(", ") + (a.length > 3 ? ` 외 ${a.length - 3}개` : "");
    const kind = a.every((x) => x.kind === "점검") ? "점검" : a.some((x) => x.kind === "점검") ? "교환·점검" : "교환";
    const ok = await send(a[0].owner, { title: `${a[0].car_name || "내 차"} 소모품 ${kind} 알람`, body: `${n} ${kind}할 때가 됐어요. 눌러서 확인하세요.`, url: "./#alarm", tag: "due-" + a[0].car, badge: a.length });
    if (ok) { await sb.rpc("srv_mark", { p_owner: a[0].owner, p_car: a[0].car, p_items: a.map((x) => x.item) }); sent += ok; }
  }
  return json({ cars: g.size, sent });
});
