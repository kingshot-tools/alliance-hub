// Supabase Edge Function "mp-lookup": asks the MightPulse API about one governor ID, or about one kingdom (all leaderboards), for server leadership.
// The API key lives only in the function secret MIGHTPULSE_KEY. Never put it in the website.
// Deploy with "Verify JWT" OFF: the function checks the login itself (mp_gate) with the caller's own token.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const PARTS = ["base", "heroes", "ranks", "gov_gear", "troops"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  try {
    const key = Deno.env.get("MIGHTPULSE_KEY");
    if (!key) return json({ ok: false, error: "not_configured" });
    const auth = req.headers.get("Authorization") || "", apikey = req.headers.get("apikey") || "";
    if (!auth.startsWith("Bearer ") || !apikey) return json({ ok: false, error: "not_allowed" }, 401);
    const body = await req.json().catch(() => ({}));
    const server = Number(body.server), id = String(body.id || "").trim(), kingdom = String(body.kingdom || "").trim();
    if (!Number.isInteger(server) || (kingdom ? !/^[0-9]{1,5}$/.test(kingdom) : !/^[0-9]{3,12}$/.test(id))) return json({ ok: false, error: "bad_input" }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, apikey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const gate = await sb.rpc("mp_gate", { p_server: server });
    if (gate.error || !gate.data || !gate.data.ok) return json({ ok: false, error: (gate.data && gate.data.error) || "not_allowed", detail: gate.error ? String(gate.error.message).slice(0, 200) : undefined }, 403);

    if (kingdom) {
      const kr = await fetch(`https://api.mightpulse.com/v1/kingdoms/${kingdom}?include=boards&limit=100`, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      if (kr.status === 404) return json({ ok: false, error: "not_found" });
      if (kr.status === 429) return json({ ok: false, error: "rate_limited", retry: kr.headers.get("Retry-After") });
      if (kr.status === 401 || kr.status === 403) return json({ ok: false, error: "key_rejected" });
      if (!kr.ok) return json({ ok: false, error: "upstream", status: kr.status });
      return json({ ok: true, data: await kr.json() });
    }
    const include = (Array.isArray(body.include) ? body.include : PARTS).filter((p: string) => PARTS.includes(p));
    const url = `https://api.mightpulse.com/v1/players/${id}?include=${(include.length ? include : ["base"]).join(",")}`;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
    let r: Response;
    try { r = await fetch(url, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, signal: ctl.signal }); }
    finally { clearTimeout(timer); }
    if (r.status === 404) return json({ ok: false, error: "not_found" });
    if (r.status === 429) return json({ ok: false, error: "rate_limited", retry: r.headers.get("Retry-After") });
    if (r.status === 401 || r.status === 403) return json({ ok: false, error: "key_rejected" });
    if (!r.ok) return json({ ok: false, error: "upstream", status: r.status });
    const data = await r.json();
    return json({ ok: true, data });
  } catch (e) {
    return json({ ok: false, error: "failed", detail: String(e).slice(0, 200) });
  }
});
