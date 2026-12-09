// 📁 supabase/functions/moderate/index.ts — ZAWAJ AI v2 (مُحصَّنة)
// ✅ المفتاح في أسرار Supabase فقط
// ✅ مستخدم مسجَّل (JWT حقيقي) ← الحدّ لكل مستخدم من الرمز نفسه لا من جسم الطلب
// ✅ طلب بمفتاح anon فقط (مسجّلون جدد / نسخ قديمة) ← حدّ أضيق لكل IP + حدّ عام
// ✅ حدود لحجم النص والصورة ونوعها
// ✅ فحص محلي (أرقام هاتف/روابط) قبل Gemini: يوفّر الحصة ويعمل حتى عند تعطله
// ✅ عند تعطل Gemini أو انتهاء حصته: يمرّ المحتوى (حتى لا يتعطل التسجيل) مع تسجيل UPSTREAM_FAIL
//
// ⚙️ في إعدادات الدالة (Settings): أطفئ «Verify JWT with legacy secret» — التحقق هنا داخل الكود.

import { GoogleGenerativeAI } from "npm:@google/generative-ai";
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = "gemini-2.5-flash-lite";

const MAX_TEXT_CHARS   = 2_000;
const MAX_IMAGE_CHARS  = 4_000_000;            // base64 ≈ 3MB
const ALLOWED_MIME     = new Set(["image/webp", "image/jpeg", "image/png"]);

const LIMIT_USER_PER_MIN = 10;
const LIMIT_ANON_PER_MIN = 6;                  // لكل IP
const LIMIT_GLOBAL_ANON_PER_MIN = 120;         // لكل نسخة تشغيل (تقريبي)
const WINDOW_MS = 60_000;

const SYSTEM_PROMPT = `أنت خبير أمن محتوى متخصص في منصات الزواج الجاد في تونس والدول الإسلامية.
مهمتك فحص المحتوى قبل حفظه والرد بـ JSON فقط بدون أي نص إضافي.

قواعد النصوص:
- ارفض أي أرقام هواتف (أرقام أو كلمات).
- ارفض روابط مواقع التواصل.
- ارفض الأسماء المستعارة — اقبل الأسماء الحقيقية فقط.
- ارفض المهن غير المنطقية.
- ارفض الألفاظ الخارجة أو الإيحاءات.

قواعد الصور:
- يجب وجه بشري حقيقي واضح.
- ارفض النظارات الشمسية أو ما يخفي الملامح (الحجاب والنقاب مقبولان).
- ارفض الفلاتر المبالغة.
- اللباس محتشم.
- ارفض الصور الجماعية أو غير البشرية.

الرد دائماً بـ JSON فقط:
قبول:  {"valid": true, "reason": ""}
رفض:   {"valid": false, "reason": "سبب الرفض بالعربية"}`;

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

// ── Parser ────────────────────────────────────────────────────
function parseGeminiResponse(text: string): { valid: boolean; reason: string } {
  try {
    return JSON.parse(text.replace(/```json|```/g, "").trim());
  } catch {
    const match = text.match(/\{[^}]+\}/);
    if (match) { try { return JSON.parse(match[0]); } catch { /* تجاهل */ } }
    return { valid: false, reason: "حدث خطأ في تفسير استجابة المراقب." };
  }
}

// ── فحص محلي (قبل Gemini) ─────────────────────────────────────
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}
function localTextCheck(text: string): { valid: boolean; reason: string } | null {
  const t = normalizeDigits(text);
  // 8 أرقام فأكثر (مع فواصل/مسافات بينها) = رقم هاتف
  const digitsOnly = t.replace(/[\s\-.()+]/g, "");
  if (/\d{8,}/.test(digitsOnly) && /(?:\d[\s\-.()]*){8,}/.test(t)) {
    return { valid: false, reason: "لا يُسمح بإدراج أرقام الهاتف." };
  }
  if (/(https?:\/\/|www\.|wa\.me\/|t\.me\/|(?:instagram|facebook|snapchat|tiktok)\.com)/i.test(t)) {
    return { valid: false, reason: "لا يُسمح بإدراج روابط." };
  }
  return null; // لا مخالفة واضحة — اترك القرار لـ Gemini
}

// ── Rate limiting (في الذاكرة — تقريبي لكل نسخة تشغيل) ───────
const buckets = new Map<string, { count: number; resetAt: number }>();
function hit(key: string, max: number): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.resetAt) { buckets.set(key, { count: 1, resetAt: now + WINDOW_MS }); return true; }
  if (b.count >= max) return false;
  b.count++;
  return true;
}
// تنظيف دوري حتى لا تنمو الذاكرة
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of buckets) if (now > v.resetAt) buckets.delete(k);
}, 5 * 60_000);

// ── Retry عند 429 ─────────────────────────────────────────────
async function withRetry<T>(fn: () => Promise<T>, retries = 1, delayMs = 2000): Promise<T> {
  try { return await fn(); }
  catch (e: any) {
    if (retries > 0 && String(e?.message).includes("429")) {
      await new Promise((r) => setTimeout(r, delayMs));
      return withRetry(fn, retries - 1, delayMs);
    }
    throw e;
  }
}

// ── هوية المستخدم ─────────────────────────────────────────────
const SUPABASE_URL  = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY      = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const authClient    = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });

type Caller = { kind: "user"; id: string } | { kind: "anon"; ip: string } | null;

async function identify(req: Request): Promise<Caller> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  if (!token) return null;
  if (token === ANON_KEY) return { kind: "anon", ip };
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data?.user) return null;
  return { kind: "user", id: data.user.id };
}

// ── Handler ───────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST")    return reply({ valid: false, reason: "Method not allowed" }, 405);

  const caller = await identify(req);
  if (!caller) return reply({ valid: false, reason: "غير مصرّح." }, 401);

  const allowed = caller.kind === "user"
    ? hit(`u:${caller.id}`, LIMIT_USER_PER_MIN)
    : hit(`ip:${caller.ip}`, LIMIT_ANON_PER_MIN) && hit("anon:all", LIMIT_GLOBAL_ANON_PER_MIN);
  if (!allowed) {
    return reply({ valid: false, reason: "لقد تجاوزت عدد الطلبات المسموح بها، حاول بعد دقيقة." }, 429);
  }

  let body: any;
  try { body = await req.json(); }
  catch { return reply({ valid: false, reason: "طلب غير صالح." }, 400); }

  const { type, content, base64Data, mimeType } = body ?? {};

  // ── نص ──
  if (type === "text") {
    if (typeof content !== "string" || !content.trim()) return reply({ valid: false, reason: "النص مطلوب." }, 400);
    if (content.length > MAX_TEXT_CHARS)               return reply({ valid: false, reason: "النص طويل جداً." }, 413);

    const local = localTextCheck(content);
    if (local) return reply(local);

    return await askGemini(async (model) => {
      const res = await model.generateContent(`${SYSTEM_PROMPT}\n\nافحص النص التالي:\n${content}`);
      return parseGeminiResponse(res.response.text());
    });
  }

  // ── صورة ──
  if (type === "image") {
    if (typeof base64Data !== "string" || !base64Data) return reply({ valid: false, reason: "بيانات الصورة مطلوبة." }, 400);
    if (base64Data.length > MAX_IMAGE_CHARS)           return reply({ valid: false, reason: "الصورة كبيرة جداً." }, 413);
    const mime = typeof mimeType === "string" ? mimeType : "image/webp";
    if (!ALLOWED_MIME.has(mime))                       return reply({ valid: false, reason: "نوع الصورة غير مدعوم." }, 415);

    return await askGemini(async (model) => {
      const res = await model.generateContent([
        { text: `${SYSTEM_PROMPT}\n\nافحص هذه الصورة:` },
        { inlineData: { mimeType: mime, data: base64Data } },
      ]);
      return parseGeminiResponse(res.response.text());
    });
  }

  return reply({ valid: false, reason: "نوع المحتوى غير معروف." }, 400);
});

// ── استدعاء Gemini: الفشل من جهته لا يوقف المستخدم ───────────
async function askGemini(
  run: (model: ReturnType<GoogleGenerativeAI["getGenerativeModel"]>) => Promise<{ valid: boolean; reason: string }>,
): Promise<Response> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    console.error("[moderate] UPSTREAM_FAIL (fail-open): GEMINI_API_KEY missing");
    return reply({ valid: true, reason: "", skipped: true });
  }
  try {
    const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({ model: MODEL });
    const result = await withRetry(() => run(model));
    return reply(result);
  } catch (e: any) {
    console.error("[moderate] UPSTREAM_FAIL (fail-open):", e?.message ?? e);
    return reply({ valid: true, reason: "", skipped: true });
  }
}
