'use client';
/**
 * 📁 components/system/AppSplash.tsx — ZAWAJ AI
 * شاشة بداية متحركة للتطبيق الأصلي فقط (Capacitor). لا تظهر في الويب.
 * - تُرسم من HTML الأولي قبل React (CSS فقط) ثم تُزال بتلاشٍ بعد مدة دنيا
 * - الثيم والخط من نفس نظام التطبيق (html.light + --font-cairo)
 */
import { useEffect, useState } from 'react';

const MIN_VISIBLE_MS = 1900;  // أقل مدة ظهور منذ بدء تحميل الصفحة
const FADE_MS        = 600;

export default function AppSplash() {
  const [hide, setHide] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (document.documentElement.getAttribute('data-native') !== '1') {
      setGone(true);
      return;
    }
    // احتياط: أخفِ شاشة النظام الأصلية (السكربت المضمّن قد أخفاها مسبقاً)
    import('@capacitor/splash-screen')
      .then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 150 }))
      .catch(() => {});

    const wait = Math.max(0, MIN_VISIBLE_MS - performance.now());
    const t1 = setTimeout(() => setHide(true), wait);
    const t2 = setTimeout(() => setGone(true), wait + FADE_MS + 80);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  if (gone) return null;

  return (
    <div id="app-splash" className={hide ? 'sp-hide' : ''} aria-hidden="true">
      <div className="sp-glow" />
      <div className="sp-ring" />
      <div className="sp-ring r2" />
      <span className="sp-dot" /><span className="sp-dot" /><span className="sp-dot" />
      <span className="sp-dot" /><span className="sp-dot" /><span className="sp-dot" />

      <h1 className="sp-logo">
        <span className="sp-ai">AI</span>
        <span className="sp-zawaj">ZAWAJ</span>
      </h1>
      <p className="sp-tag">ابحث عن شريك حياتك بأمان وذكاء</p>
      <div className="sp-bar" />
    </div>
  );
}
