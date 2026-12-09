/**
 * 📁 supabase/functions/delete-voice-message/index.ts — ZAWAJ AI (مُحصَّنة)
 * ✅ يتطلب جلسة مستخدم (JWT) — قبل: أي أحد بمفتاح anon يحذف أي رسالة/ملف
 * ✅ يتأكد أن المستخدم طرف في الرسالة: نقرأها بصلاحياته هو (RLS) — إن لم يرها فلا يحذفها
 * ✅ مسار الملف يُؤخذ من قاعدة البيانات لا من الطلب
 *
 * ⚙️ Settings: يمكن إبقاء Verify JWT مفعّلاً أو إطفاؤه — التحقق هنا داخل الكود.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST')    return json({ error: 'method_not_allowed' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'unauthorized' }, 401);

    const url = Deno.env.get('SUPABASE_URL')!;
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: 'unauthorized' }, 401);

    let body: any;
    try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400); }
    const messageId = body?.messageId;
    if (typeof messageId !== 'string' || !UUID_RE.test(messageId)) return json({ error: 'bad_request' }, 400);

    // يقرأ بصلاحيات المستخدم: إن لم يكن طرفاً في المحادثة لن تعيد RLS شيئاً
    const { data: msg } = await userClient
      .from('messages').select('id, audio_url, sender_id').eq('id', messageId).maybeSingle();
    if (!msg) return json({ ok: true });            // غير موجودة أو ليست لك — لا نكشف الفرق

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    const audio = msg.audio_url;
    if (audio && typeof audio === 'string' && !audio.startsWith('http') && !audio.includes('..')) {
      const { error } = await admin.storage.from('chat_vocal').remove([audio]);
      if (error) console.error('[delete-voice-message] storage error:', error.message);
    }
    await admin.from('messages').delete().eq('id', msg.id);

    return json({ ok: true });
  } catch (e) {
    console.error('[delete-voice-message]', e);
    return json({ error: 'server_error' }, 500);
  }
});
