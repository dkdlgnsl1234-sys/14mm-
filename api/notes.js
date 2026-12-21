// 소감 말풍선 저장소 — Vercel 함수 + Upstash Redis(REST)
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ADMIN = process.env.ADMIN_KEY || "";
const KEY = "notes:v1";

async function redis(cmd) {
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!URL_ || !TOKEN) return res.status(503).json({ error: "storage" });
  try {
    if (req.method === "GET") {
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=4, stale-while-revalidate=4");
      const raw = await redis(["LRANGE", KEY, "0", "299"]);
      const notes = (raw || []).map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean).reverse();
      return res.status(200).json({ notes });
    }
    if (req.method === "POST") {
      let b = req.body;
      if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
      b = b || {};
      const name = clean(b.name, 12), msg = clean(b.msg, 120);
      if (!msg) return res.status(400).json({ error: "empty" });
      const ip = clean(String(req.headers["x-forwarded-for"] || "").split(",")[0] || "anon", 64);
      const ok = await redis(["SET", "rl:" + ip, "1", "NX", "EX", "8"]);
      if (ok === null) return res.status(429).json({ error: "slow" });
      const note = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: name || "익명", msg, t: Date.now() };
      await redis(["LPUSH", KEY, JSON.stringify(note)]);
      await redis(["LTRIM", KEY, "0", "999"]);
      return res.status(200).json({ ok: true, note });
    }
    if (req.method === "DELETE") {
      const q = req.query || {};
      if (!ADMIN || q.key !== ADMIN) return res.status(403).json({ error: "admin" });
      const raw = await redis(["LRANGE", KEY, "0", "999"]);
      const hit = (raw || []).find((s) => { try { return JSON.parse(s).id === q.id; } catch (e) { return false; } });
      if (hit) await redis(["LREM", KEY, "1", hit]);
      return res.status(200).json({ ok: !!hit });
    }
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: "server" });
  }
};
