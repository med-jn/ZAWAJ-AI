ZAWAJ AI — تحصين دالة moderate

الملفان:
  supabase/functions/moderate/index.ts   الدالة الجديدة (تُلصق في لوحة Supabase)
  lib/moderate.ts                        يرسل رمز المستخدم إن وُجدت جلسة (فك الضغط في المشروع)

النشر من لوحة Supabase (بلا طرفية):
 1) Edge Functions ← moderate ← تبويب Code ← احذف المحتوى القديم والصق محتوى index.ts كاملًا ← Deploy.
 2) تبويب Settings ← أطفئ «Verify JWT with legacy secret» ← Save changes.
    (التحقق صار داخل الكود. إبقاؤه مفعّلًا قد يرفض رموز المستخدمين الجديدة.)
 3) تأكد في Secrets أن GEMINI_API_KEY موجود.
 4) بعدها ابنِ التطبيق بـ build-release.bat بعد فك lib/moderate.ts.

النسخ القديمة من التطبيق (ترسل مفتاح anon) تظل تعمل بحدّ أضيق لكل IP.
فحص بعد النشر: Edge Functions ← moderate ← Logs — ابحث عن UPSTREAM_FAIL لمعرفة متى فاتك الفحص بسبب Gemini.
