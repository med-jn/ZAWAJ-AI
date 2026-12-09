/**
 * 📁 supabase/functions/konnect-webhook/index.ts — ZAWAJ AI (مُحصَّنة)
 *
 * ✅ يربط الإشعار بالطلب: payment_ref يجب أن يساوي konnect_ref المحفوظ لهذا الطلب عند الإنشاء
 *    (قبل: يكفي أي payment_ref مكتمل + order_id لطلب كبير غير مدفوع ← عملات مجانية)
 * ✅ يتحقق من Konnect نفسه (لا يثق بالـ payload)
 * ✅ منع الازدواج ذرّياً: تحديث الحالة بشرط status <> 'completed' ثم الإضافة فقط لمن فاز
 * ✅ إضافة الرصيد بمقارنة-وتبديل (CAS) فلا يضيع تحديث متزامن
 *
 * النشر: يُنشر بدون JWT (Konnect لا يملك توكن): أطفئ Verify JWT في Settings
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (body: string, status: number) => new Response(body, { status });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return text('Method Not Allowed', 405);

  let payload: any;
  try { payload = await req.json(); } catch { return text('Invalid JSON', 400); }

  const payment_ref = typeof payload?.payment_ref === 'string' ? payload.payment_ref : '';
  const order_id    = typeof payload?.order_id    === 'string' ? payload.order_id    : '';
  if (!payment_ref || !order_id || !UUID_RE.test(order_id) || payment_ref.length > 100) {
    return text('Missing or invalid payment_ref/order_id', 400);
  }

  const konnectKey = Deno.env.get('KONNECT_API_KEY');
  if (!konnectKey) { console.error('[konnect-webhook] KONNECT_API_KEY not set'); return text('Server config error', 500); }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // 1) سجل الطلب
  const { data: kp, error: kpErr } = await supabase
    .from('konnect_payments')
    .select('payment_id, user_id, coins_amount, package_id, status, konnect_ref')
    .eq('payment_id', order_id).single();
  if (kpErr || !kp) { console.error('[konnect-webhook] order not found:', order_id); return text('Payment record not found', 404); }
  if (kp.status === 'completed') return text('Already processed', 200);

  // 2) ربط الإشعار بهذا الطلب بالذات (أهم فحص)
  if (!kp.konnect_ref || kp.konnect_ref !== payment_ref) {
    console.error('[konnect-webhook] REF MISMATCH — rejected', { order_id, got: payment_ref });
    return text('Reference mismatch', 403);
  }

  // 3) التحقق من الدفع لدى Konnect
  let konnectStatus: any;
  try {
    const verifyRes = await fetch(`https://api.konnect.network/api/v2/payments/${encodeURIComponent(payment_ref)}`, {
      headers: { 'x-api-key': konnectKey },
    });
    if (!verifyRes.ok) { console.error('[konnect-webhook] verify failed:', verifyRes.status); return text('Konnect verify error', 502); }
    konnectStatus = await verifyRes.json();
  } catch (e) { console.error('[konnect-webhook] network error:', e); return text('Network error', 502); }

  const p = konnectStatus?.payment;
  if (p?.status !== 'completed') { console.log(`[konnect-webhook] ${payment_ref} not completed:`, p?.status); return text('Not completed', 200); }
  // إن أعاد Konnect معرّف الطلب فيجب أن يطابق
  const kOrder = p?.orderId ?? p?.order_id;
  if (kOrder && String(kOrder) !== order_id) {
    console.error('[konnect-webhook] ORDER MISMATCH — rejected', { order_id, kOrder });
    return text('Order mismatch', 403);
  }

  // 4) حجز الطلب ذرّياً — من يفوز بهذا التحديث وحده يضيف الرصيد
  const { data: claimed, error: claimErr } = await supabase
    .from('konnect_payments')
    .update({ status: 'completed', webhook_payload: payload, completed_at: new Date().toISOString() })
    .eq('payment_id', order_id).neq('status', 'completed')
    .select('payment_id').maybeSingle();
  if (claimErr) { console.error('[konnect-webhook] claim error:', claimErr.message); return text('DB error', 500); }
  if (!claimed)  return text('Already processed', 200);

  const undoClaim = () => supabase.from('konnect_payments')
    .update({ status: 'pending', completed_at: null }).eq('payment_id', order_id);

  // 5) إضافة الرصيد (CAS)
  let newBalance: number | null = null;
  let freeBalance = 0;
  for (let i = 0; i < 6 && newBalance === null; i++) {
    const { data: w } = await supabase.from('wallets').select('balance, balance_free').eq('id', kp.user_id).single();
    if (!w) { console.error('[konnect-webhook] wallet not found:', kp.user_id); await undoClaim(); return text('Wallet not found', 404); }
    const next = Number(w.balance) + Number(kp.coins_amount);
    const { data: upd } = await supabase.from('wallets')
      .update({ balance: next, updated_at: new Date().toISOString() })
      .eq('id', kp.user_id).eq('balance', w.balance).select('balance').maybeSingle();
    if (upd) { newBalance = next; freeBalance = Number(w.balance_free ?? 0); }
  }
  if (newBalance === null) { console.error('[konnect-webhook] CAS exhausted'); await undoClaim(); return text('Busy, retry', 500); }

  // 6) سجل المعاملة (فشله لا يلغي الإضافة)
  const { error: txErr } = await supabase.from('point_transactions').insert({
    user_id: kp.user_id, amount: kp.coins_amount, balance_after: newBalance + freeBalance,
    source: 'konnect', payment_id: kp.payment_id, notes: `شراء ${kp.coins_amount} نقطة — ${kp.package_id}`,
  });
  if (txErr) console.error('[konnect-webhook] tx log error:', txErr.message);

  console.log(`[konnect-webhook] ✅ +${kp.coins_amount} coins → user ${kp.user_id}`);
  return text('OK', 200);
});
