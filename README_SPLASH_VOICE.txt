ZAWAJ AI — شاشة البداية + تحصين delete-voice-message

فك الضغط في جذر المشروع واسمح بالاستبدال:
  android/app/src/main/res/drawable*/splash.png   (11 ملفاً) — شاشة بداية داكنة بشعار ZAWAJ AI تحل محل الافتراضية البيضاء
  android/app/src/main/res/values/styles.xml       خلفية داكنة لشاشة أندرويد 12+
  capacitor.config.ts                              إعدادات SplashScreen (إخفاء تلقائي بحدّ أقصى 2.5 ثانية)
  components/layout/ClientLayout.tsx               يُخفي الشاشة فور جاهزية التطبيق

دالة Supabase (الصقها في لوحة Edge Functions):
  supabase/functions/delete-voice-message/index.ts

بعد ذلك: build-release.bat.
تنبيه: التطبيق يستدعي delete-voice-messages (بحرف s)؛ تأكد من اسم الدالة المنشورة وانشر الكود تحت الاسم الذي يستدعيه التطبيق.
