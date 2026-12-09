ZAWAJ AI — شاشة بداية متحركة (للتطبيق فقط)

1) فك الضغط في جذر المشروع واسمح بالاستبدال.
2) احذف كل صور splash.png القديمة (الافتراضية + التي أرسلتها سابقًا) وإلا تتغلب على الجديدة.
   من جذر المشروع في PowerShell:
      Get-ChildItem android\app\src\main\res -Recurse -Filter splash.png | Remove-Item -Verbose
3) ابنِ: build-release.bat

الملفات:
  app/layout.tsx                    يضيف الشاشة المتحركة + اكتشاف التطبيق الأصلي (data-native)
  app/splash.css                    الحركة والثيمين (داكن/فاتح) وخط Cairo
  components/system/AppSplash.tsx   يتحكم بالظهور والتلاشي (حد أدنى 1.9 ثانية)
  capacitor.config.ts               SplashScreen: FIT_XY + مهلة احتياطية
  android/.../values/styles.xml, colors_splash.xml, values-night/colors_splash.xml
  android/.../drawable/splash.xml, drawable-night/splash.xml   خلفية تدرّج بلا نص

في الويب (المتصفح) لا تظهر الشاشة المتحركة إطلاقًا.
شاشة النظام الأصلية صارت تدرّجًا لونيًا فقط؛ الحركة كلها في الشاشة المتحركة بعدها مباشرة.
