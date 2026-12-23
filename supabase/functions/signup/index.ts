// 초대코드로 가입: 메일 인증 없이 바로 쓸 수 있는 계정을 만들고, 코드에 붙은 기존 기록을 옮김
import { createClient } from "npm:@supabase/supabase-js@2.86.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const b = await req.json().catch(() => null);
  const email = String(b?.email ?? "").trim().toLowerCase(), password = String(b?.password ?? ""), code = String(b?.code ?? "").trim().toUpperCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ error: "email" }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: "password" }, 400);
  if (!code || code.length > 40) return json({ error: "code" }, 400);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { data: ok, error: e1 } = await sb.rpc("srv_invite_take", { p_hash: hash });
  if (e1) return json({ error: "server" }, 500);
  if (!ok) return json({ error: "code" }, 403);
  const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) {
    await sb.rpc("srv_invite_back", { p_hash: hash });
    return json({ error: /already|exists|registered/i.test(error?.message ?? "") ? "exists" : /password/i.test(error?.message ?? "") ? "password" : "server" }, 400);
  }
  const { data: moved } = await sb.rpc("srv_invite_seed", { p_hash: hash, p_owner: data.user.id });
  return json({ ok: true, moved: moved ?? 0 });
});
