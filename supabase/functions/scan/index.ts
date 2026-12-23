// 정비 명세서 사진 인식. ANTHROPIC_API_KEY를 비밀값으로 넣기 전에는 꺼져 있음
import { createClient } from "npm:@supabase/supabase-js@2.86.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
const DAILY = 20;
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const key = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
  if (req.method === "GET") return json({ ready: !!key });
  if (!key) return json({ error: "not_ready" }, 503);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: u } = await sb.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
  if (!u?.user) return json({ error: "session_expired" }, 401);
  const b = await req.json().catch(() => null);
  const images = Array.isArray(b?.images) ? b.images.slice(0, 5) : [], prompt = String(b?.prompt ?? "").slice(0, 6000);
  if (!images.length || !prompt || images.some((x: unknown) => typeof x !== "string" || x.length > 2_800_000 || !/^[A-Za-z0-9+/=]+$/.test(x))) return json({ error: "image_rejected" }, 400);
  const { data: ok } = await sb.rpc("srv_scan_count", { p_owner: u.user.id, p_max: DAILY });
  if (!ok) return json({ error: "rate_limited" }, 429);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-sonnet-5-6", max_tokens: 6000, messages: [{ role: "user", content: [...images.map((data: string) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })), { type: "text", text: prompt }] }] }),
  });
  if (!r.ok) { console.error("anthropic", r.status, (await r.text()).slice(0, 300)); return json({ error: r.status === 429 ? "rate_limited" : "upstream_error" }, 502); }
  const text = ((await r.json()).content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
  try { return json({ value: JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) }); } catch { return json({ error: "invalid_json" }, 502); }
});
