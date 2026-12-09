'use client';
/**
 * 📁 lib/services/AppOpenService.ts — ZAWAJ AI
 * إعلان App Open عند فتح التطبيق وعند العودة إليه. هذا هو الشكل الذي تسمح به سياسة AdMob
 * لإعلانات الإقلاع (الإعلان البيني عند تحميل التطبيق مخالف للسياسة).
 *
 * ⚠️ خامل افتراضياً: لا يعمل إلا إذا (1) ضُبط NEXT_PUBLIC_ADMOB_APPOPEN_ID
 *    و(2) كانت حزمة @capacitor-community/admob بالإصدار 8.5.x أو أحدث.
 *
 * قواعد الإزعاج:
 *  - لا إعلان في أول تشغيل للتطبيق على الجهاز
 *  - الإقلاع البارد: مرة واحدة، بعد انتهاء شاشة البداية وبحد أقصى انتظار 4.5ث وإلا يُتجاوز
 *  - العودة من الخلفية: فقط بعد غياب ≥ 3 دقائق، وبفاصل ≥ 30 دقيقة بين إعلانين
 *  - لا يتداخل مع أي إعلان بملء الشاشة آخر (يتنسّق عبر adState و AdManager)
 */
import { IS_NATIVE, loadAdMob, initAdMob, adState } from './admobCore';
import { noteExternalFullscreenAd, msSinceLastFullscreen } from './AdManager';

const APPOPEN_ID = process.env.NEXT_PUBLIC_ADMOB_APPOPEN_ID || '';

const COLD_SHOW_AFTER_MS   = 2_200;
const COLD_MAX_WAIT_MS     = 4_500;
const RESUME_MIN_AWAY_MS   = 3 * 60_000;
const MIN_GAP_BETWEEN_MS   = 30 * 60_000;
const OTHER_AD_COOLDOWN_MS = 60_000;
const LAUNCH_KEY           = 'zawaj_launch_count';

let started = false;
let loading = false;
let showing = false;
let lastShownAt = 0;
let backgroundedAt = 0;

function bumpLaunchCount(): number {
  try {
    const n = (parseInt(localStorage.getItem(LAUNCH_KEY) || '0', 10) || 0) + 1;
    localStorage.setItem(LAUNCH_KEY, String(n));
    return n;
  } catch { return 99; }
}

async function getAdMob() {
  const mod = await loadAdMob();
  const AdMob: any = mod.AdMob;
  if (typeof AdMob.loadAppOpen !== 'function') return null; // إصدار قديم من الحزمة
  return { mod, AdMob };
}

async function load() {
  if (loading || showing) return;
  loading = true;
  try {
    const ctx = await getAdMob();
    if (!ctx) return;
    await ctx.AdMob.loadAppOpen({ adId: APPOPEN_ID });
  } catch (e) {
    console.warn('[AppOpen] load failed', e);
  } finally {
    loading = false;
  }
}

async function isLoaded(): Promise<boolean> {
  try {
    const ctx = await getAdMob();
    if (!ctx) return false;
    const r = await ctx.AdMob.isAppOpenLoaded();
    return !!r?.value;
  } catch { return false; }
}

function eligible(): boolean {
  if (showing || adState.fullscreenShowing) return false;
  if (msSinceLastFullscreen() < OTHER_AD_COOLDOWN_MS) return false;
  if (lastShownAt && Date.now() - lastShownAt < MIN_GAP_BETWEEN_MS) return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
  return true;
}

async function show(): Promise<boolean> {
  if (!eligible() || !(await isLoaded())) return false;
  const ctx = await getAdMob();
  if (!ctx) return false;
  showing = true;
  adState.fullscreenShowing = true;
  lastShownAt = Date.now();
  try {
    await ctx.AdMob.showAppOpen();
    return true;
  } catch (e) {
    console.warn('[AppOpen] show failed', e);
    onClosed();
    return false;
  }
}

function onClosed() {
  showing = false;
  adState.fullscreenShowing = false;
  noteExternalFullscreenAd();
  load(); // جهّز التالي
}

export async function initAppOpen() {
  if (!IS_NATIVE || !APPOPEN_ID || started) return;
  started = true;

  try {
    await initAdMob();
    const ctx = await getAdMob();
    if (!ctx) { console.log('[AppOpen] plugin has no App Open support (upgrade to 8.5.x)'); return; }

    const E: any = (ctx.mod as any).AppOpenAdPluginEvents ?? {};
    await ctx.AdMob.addListener(E.Closed       ?? 'appOpenAdClosed',       onClosed);
    await ctx.AdMob.addListener(E.FailedToShow ?? 'appOpenAdFailedToShow', onClosed);

    const launches = bumpLaunchCount();
    load();

    // ── الإقلاع البارد (ليس في أول تشغيل) ──
    if (launches >= 2) {
      const t0 = Date.now();
      const attempt = async () => {
        if (await show()) return;
        if (Date.now() - t0 < COLD_MAX_WAIT_MS) setTimeout(attempt, 400);
      };
      setTimeout(attempt, COLD_SHOW_AFTER_MS);
    }

    // ── العودة من الخلفية ──
    const { App } = await import('@capacitor/app');
    await App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) { backgroundedAt = Date.now(); return; }
      if (!backgroundedAt || Date.now() - backgroundedAt < RESUME_MIN_AWAY_MS) return;
      backgroundedAt = 0;
      show().then((shown) => { if (!shown) load(); });
    });
  } catch (e) {
    console.warn('[AppOpen] init failed', e);
  }
}
