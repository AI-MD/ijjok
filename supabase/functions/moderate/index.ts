// 이쪽 — 프로필 심사 (Supabase Edge Function)
// 운영자 UID(ADMIN_UIDS)만 접근. 대기 프로필 목록 조회 + 승인/거부. service_role은 함수 내부에서만.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const URL_ = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth = createClient(URL_, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    let user = null;
    try { ({ data: { user } } = await auth.auth.getUser()); } catch (_) { /* */ }
    if (!user) return json({ error: "unauthorized" }, 401);
    const admins = (Deno.env.get("ADMIN_UIDS") || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!admins.includes(user.id)) return json({ error: "forbidden" }, 403);

    const db = createClient(URL_, SR, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));

    if (body.action === "list") {
      const { data } = await db.from("profiles")
        .select("id,nickname,birth_year,bio,position,region,photo_path,created_at")
        .eq("status", "pending").order("created_at").limit(50);
      const items = [];
      for (const p of (data ?? [])) {
        let photo = null;
        if (p.photo_path) {
          const { data: sig } = await db.storage.from("photos").createSignedUrl(p.photo_path, 600);
          photo = sig?.signedUrl ?? null;
        }
        items.push({ ...p, photo });
      }
      return json({ pending: items });
    }
    if (body.action === "decide" && body.id && ["approved", "rejected"].includes(body.status)) {
      const { error } = await db.from("profiles").update({ status: body.status }).eq("id", body.id);
      if (error) return json({ error: String(error.message) }, 500);
      return json({ ok: true });
    }
    return json({ error: "bad_request" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
