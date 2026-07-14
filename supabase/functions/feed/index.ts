// 이쪽 — 둘러보기 피드 (Supabase Edge Function)
// 민감 로직 중앙화: 요청자 JWT 검증 → 승인·차단·본인·기존좋아요 제외 → 사진 서명URL(단기) 발급.
// 사진 버킷은 비공개라 이 함수만 service_role로 서명URL을 만든다(아웃팅 방지).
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
    try { ({ data: { user } } = await auth.auth.getUser()); } catch (_) { /* 401로 */ }
    if (!user) return json({ error: "unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const limit = Math.min(Number(body.limit) || 15, 30);
    const db = createClient(URL_, SR, { auth: { persistSession: false } });
    const signed = async (path: string | null) => {
      if (!path) return null;
      const { data } = await db.storage.from("photos").createSignedUrl(path, 300);
      return data?.signedUrl ?? null;
    };
    const age = (y: number | null) => (y ? new Date().getUTCFullYear() - y : null);

    // 💞 매칭 모드: 서로 좋아요한 상대만 (연락 힌트 노출)
    if (body.mode === "matches") {
      const [sent, recv] = await Promise.all([
        db.from("likes").select("to_uid").eq("from_uid", user.id),
        db.from("likes").select("from_uid").eq("to_uid", user.id),
      ]);
      const sentSet = new Set((sent.data ?? []).map((r) => r.to_uid));
      const mutual = [...new Set((recv.data ?? []).map((r) => r.from_uid))].filter((id) => sentSet.has(id));
      if (!mutual.length) return json({ matches: [] });
      const { data: ms } = await db.from("profiles")
        .select("id,nickname,birth_year,bio,position,region,photo_path,status,details").in("id", mutual);
      const out = [];
      for (const p of (ms ?? [])) {
        if (p.status !== "approved") continue;
        out.push({ id: p.id, nickname: p.nickname, age: age(p.birth_year), bio: p.bio,
          position: p.position, region: p.region, details: p.details||{}, photo: await signed(p.photo_path) });
      }
      return json({ matches: out });
    }

    // 내가 이미 좋아요/차단한 상대 + 나를 차단한 상대 제외
    const [liked, blkOut, blkIn, myLoc, allLoc] = await Promise.all([
      db.from("likes").select("to_uid").eq("from_uid", user.id),
      db.from("blocks").select("blocked").eq("blocker", user.id),
      db.from("blocks").select("blocker").eq("blocked", user.id),
      db.from("profile_loc").select("lat,lng").eq("id", user.id).maybeSingle(),
      db.from("profile_loc").select("id,lat,lng"),
    ]);
    const excl = new Set<string>([user.id]);
    (liked.data ?? []).forEach((r) => excl.add(r.to_uid));
    (blkOut.data ?? []).forEach((r) => excl.add(r.blocked));
    (blkIn.data ?? []).forEach((r) => excl.add(r.blocker));

    // 거리 계산용 (좌표는 응답에 절대 넣지 않음 — km만)
    const locMap = new Map<string, { lat: number; lng: number }>();
    (allLoc.data ?? []).forEach((r) => locMap.set(r.id, { lat: r.lat, lng: r.lng }));
    const me = myLoc.data;
    const haversine = (la1: number, lo1: number, la2: number, lo2: number) => {
      const R = 6371, r = (x: number) => x * Math.PI / 180;
      const dLa = r(la2 - la1), dLo = r(lo2 - lo1);
      const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(la1)) * Math.cos(r(la2)) * Math.sin(dLo / 2) ** 2;
      return R * 2 * Math.asin(Math.sqrt(h));
    };

    const { data: rows, error } = await db.from("profiles")
      .select("id,nickname,birth_year,bio,position,region,photo_path,details,updated_at")
      .eq("status", "approved").limit(400);
    if (error) return json({ error: String(error.message) }, 500);

    // 거리 붙이기 → 위치 있는 사람은 가까운 순, 없으면 뒤에 최신순
    const cand = (rows ?? []).filter((p) => !excl.has(p.id)).map((p) => {
      let dist = null;
      if (me && locMap.has(p.id)) {
        const o = locMap.get(p.id)!;
        dist = haversine(me.lat, me.lng, o.lat, o.lng);
      }
      return { p, dist };
    });
    cand.sort((a, b) => {
      if (a.dist == null && b.dist == null) return (b.p.updated_at || "").localeCompare(a.p.updated_at || "");
      if (a.dist == null) return 1;
      if (b.dist == null) return -1;
      return a.dist - b.dist;
    });

    const out = [];
    for (const { p, dist } of cand) {
      if (out.length >= limit) break;
      let photo = null;
      if (p.photo_path) {
        const { data: sig } = await db.storage.from("photos").createSignedUrl(p.photo_path, 300);
        photo = sig?.signedUrl ?? null;
      }
      out.push({
        id: p.id, nickname: p.nickname,
        age: p.birth_year ? new Date().getUTCFullYear() - p.birth_year : null,
        bio: p.bio, position: p.position, region: p.region,
        details: p.details || {},
        distance: dist == null ? null : (dist < 1 ? Math.round(dist * 10) / 10 : Math.round(dist)),
        photo,
      });
    }
    return json({ profiles: out, viewer: user.id.slice(0, 8), hasLoc: !!me });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
