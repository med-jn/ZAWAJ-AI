// ══════════════════════════════════════════════════════════════
// 📁 supabase/functions/deduct-gift-coins/index.ts — ZAWAJ AI v3 (مُحصَّنة)
// ✅ الخصم بمقارنة-وتبديل (CAS): طلبان متزامنان لا يخصمان مرة واحدة فقط
//    (قبل: كلاهما يقرأ 10 ويكتب 5 ← يدفع المستخدم مرة ويحصل على اثنين)
// ✅ التحقق من نوع target_id
// ══════════════════════════════════════════════════════════════
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const COSTS: Record<string, number> = { like: 5, pass: 1, view: 1, message: 10, voice_message: 10 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ success: false, error: 'unauthorized' }, 401);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ success: false, error: 'unauthorized' }, 401);

    let body: any;
    try { body = await req.json(); } catch { return json({ success: false, error: 'bad_request' }, 400); }
    const { action, target_id, notes } = body ?? {};

    const cost = typeof action === 'string' && Object.hasOwn(COSTS, action) ? COSTS[action] : undefined;
    if (cost === undefined) return json({ success: false, error: 'invalid_action' }, 400);
    if (target_id != null && (typeof target_id !== 'string' || !UUID_RE.test(target_id))) {
      return json({ success: false, error: 'invalid_target' }, 400);
    }
    if (target_id && target_id === user.id) return json({ success: false, error: 'self_interaction' }, 400);

    // خصم ذرّي: نحدّث فقط إذا بقي الرصيد كما قرأناه، وإلا نعيد القراءة (حتى 6 مرات)
    let after: number | null = null;
    let lastBalance = 0;
    for (let i = 0; i < 6 && after === null; i++) {
      const { data: wallet, error: wErr } = await admin.from('wallets').select('balance_free').eq('id', user.id).single();
      if (wErr || !wallet) return json({ success: false, error: 'wallet_not_found' }, 404);
      const current = Number(wallet.balance_free ?? 0);
      lastBalance = current;
      if (current < cost) {
        return json({ success: false, error: 'insufficient_balance', balance_free: current, required: cost }, 402);
      }
      const { data: upd } = await admin.from('wallets')
        .update({ balance_free: current - cost, updated_at: new Date().toISOString() })
        .eq('id', user.id).eq('balance_free', wallet.balance_free)
        .select('balance_free').maybeSingle();
      if (upd) after = Number(upd.balance_free);
    }
    if (after === null) {
      console.error('[deduct-gift-coins] CAS exhausted for', user.id);
      return json({ success: false, error: 'busy', balance_free: lastBalance }, 409);
    }

    const { error: txError } = await admin.from('gift_transactions').insert({
      user_id: user.id, action, target_id: target_id ?? null, amount: -cost,
      balance_after: after, source: 'action', notes: typeof notes === 'string' ? notes.slice(0, 200) : action,
    });
    if (txError) console.error('[deduct-gift-coins] tx log error:', txError.message);

    return json({ success: true, action, cost, balance_free: after });
  } catch (err) {
    console.error('[deduct-gift-coins] unexpected error:', err);
    return json({ success: false, error: 'server_error' }, 500);
  }
});
