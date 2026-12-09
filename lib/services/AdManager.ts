'use client';
/**
 * 📁 lib/services/AdManager.ts — ZAWAJ AI v3
 * ✅ سياسة تردد موحّدة لكل مواضع الإعلان البيني (التصفح + فتح الملف الشخصي)
 * ✅ متوافق مع سياسة AdMob: لا أكثر من إعلان واحد كل إجراءين، ولا إعلان فور إغلاق آخر،
 *    ولا إعلان والتطبيق في الخلفية، وفترة سماح في بداية الجلسة
 * ✅ يتنسّق مع إعلان App Open (AppOpenService) فلا يتداخلان
 * ✅ watchdog: لا يمكن أن يعلق الانتقال إذا لم يصل حدث الإغلاق
 */
import {
  IS_NATIVE, loadAdMob, initAdMob, adState,
  INTERSTITIAL_ID, INTERSTITIAL_IS_TEST,
} from './admobCore';

// ── إعدادات التردد (عدّلها هنا فقط) ───────────────────────────
type Kind = 'swipe' | 'profile';
const MIN_INTERVAL_MS: Record<Kind, number> = {
  swipe:   45_000,  // التصفح: كل 10 بطاقات (home) بشرط مرور 45ث على آخر إعلان
  profile: 75_000,  // فتح ملف شخصي: بشرط مرور 75ث على آخر إعلان
};
const MIN_ACTIONS_BETWEEN = 2;      // سياسة AdMob: إعلان واحد كحد أقصى كل إجراءين للمستخدم
const SESSION_GRACE_MS    = 90_000; // لا إعلان بيني في أول 90 ثانية من فتح التطبيق
const MAX_PER_SESSION     = 20;

const sessionStartAt = Date.now();

let listenersP: Promise<void> | null = null;
let isPreparing = false;
let isReady     = false;
let isShowing   = false;
let lastShownAt = 0;          // آخر عرض أو إغلاق لأي إعلان بملء الشاشة
let sessionCount = 0;
let actionsSinceAd = 0;
let pendingCallback: (() => void) | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

// إعادة المحاولة بتباعد متزايد (30ث ← 60ث ← … ← 5د) عند غياب الإعلانات (No fill)
const RETRY_MIN_MS = 30_000;
const RETRY_MAX_MS = 5 * 60_000;
let retryDelay = RETRY_MIN_MS;

function scheduleRetry() {
  if (retryTimer) return;
  const delay = retryDelay;
  retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
  retryTimer = setTimeout(() => { retryTimer = null; preloadInterstitial(); }, delay);
}

function finish() {
  isShowing = false;
  adState.fullscreenShowing = false;
  isReady = false;
  lastShownAt = Date.now();   // الفاصل يُحسب من لحظة الإغلاق
  actionsSinceAd = 0;
  preloadInterstitial();      // جهّز الإعلان التالي
  const cb = pendingCallback;
  pendingCallback = null;
  cb?.();
}

function setupListeners(): Promise<void> {
  if (!listenersP) {
    listenersP = (async () => {
      await initAdMob();
      const mod = await loadAdMob();
      const { AdMob } = mod;
      const E: any = (mod as any).InterstitialAdPluginEvents ?? {};

      await AdMob.addListener(E.Loaded         ?? 'interstitialAdLoaded',
        () => { isReady = true; isPreparing = false; retryDelay = RETRY_MIN_MS; });
      await AdMob.addListener(E.FailedToLoad   ?? 'interstitialAdFailedToLoad',
        (e: any) => {
          console.error('[AdManager] load failed:', e);
          isReady = false; isPreparing = false; scheduleRetry();
        });
      await AdMob.addListener(E.Dismissed      ?? 'interstitialAdDismissed', finish);
      await AdMob.addListener(E.FailedToShow   ?? 'interstitialAdFailedToShow',
        (e: any) => { console.error('[AdManager] show failed:', e); finish(); });
    })().catch((e) => { listenersP = null; throw e; });
  }
  return listenersP;
}

/** حمّل إعلاناً مسبقاً (تُستدعى عند فتح الهوم والملف الشخصي وبعد كل عرض تلقائياً) */
export async function preloadInterstitial() {
  if (!IS_NATIVE || isPreparing || isReady) return;
  isPreparing = true;
  try {
    await setupListeners();
    const { AdMob } = await loadAdMob();
    await AdMob.prepareInterstitial({
      adId:      INTERSTITIAL_ID,
      isTesting: INTERSTITIAL_IS_TEST,
    });
    isReady = true;
    isPreparing = false;
    retryDelay = RETRY_MIN_MS;
    console.log('[AdManager] interstitial ready');
  } catch (e) {
    isReady = false;
    isPreparing = false;
    console.error(`[AdManager] preload error code=${(e as any)?.code} message=${(e as any)?.message}`, e);
    scheduleRetry();
  }
}

// ── التنسيق مع إعلانات ملء الشاشة الأخرى (App Open / Rewarded) ─────
/** يُستدعى عند انتهاء أي إعلان بملء الشاشة من خارج هذا الملف */
export function noteExternalFullscreenAd() {
  lastShownAt = Date.now();
  actionsSinceAd = 0;
}
export function msSinceLastFullscreen(): number {
  return Date.now() - lastShownAt;
}
/** إجراء مستخدم (فتح/تمرير) لا يعرض إعلاناً بذاته */
export function noteUserAction() { actionsSinceAd++; }

function appVisible(): boolean {
  try { return typeof document === 'undefined' || document.visibilityState === 'visible'; }
  catch { return true; }
}

function canShow(kind: Kind): boolean {
  if (!IS_NATIVE || !appVisible()) return false;
  if (isShowing || adState.fullscreenShowing || !isReady) return false;
  if (sessionCount >= MAX_PER_SESSION) return false;
  if (Date.now() - sessionStartAt < SESSION_GRACE_MS) return false;
  if (Date.now() - lastShownAt < MIN_INTERVAL_MS[kind]) return false;
  if (kind === 'profile' && actionsSinceAd < MIN_ACTIONS_BETWEEN) return false;
  return true;
}

async function doShow(): Promise<void> {
  const { AdMob } = await loadAdMob();
  isShowing = true;
  adState.fullscreenShowing = true;
  lastShownAt = Date.now();
  sessionCount++;
  await AdMob.showInterstitial();
}

/** التصفح (home): يعرض الإعلان إن كان جاهزاً ومسموحاً. يرجع true إذا عُرض فعلاً. */
export async function showInterstitialIfReady(): Promise<boolean> {
  if (!canShow('swipe')) {
    if (IS_NATIVE && !isReady) preloadInterstitial();
    return false;
  }
  try {
    await doShow();
    return true;
  } catch (e) {
    console.error('[AdManager] show error:', e);
    isShowing = false;
    adState.fullscreenShowing = false;
    isReady = false;
    preloadInterstitial();
    return false;
  }
}

function showThenRun(kind: Kind, onComplete: () => void) {
  if (!canShow(kind)) {
    if (IS_NATIVE && !isReady) preloadInterstitial();
    onComplete();
    return;
  }

  let done = false;
  let wd: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    if (done) return;
    done = true;
    if (wd) clearTimeout(wd);
    onComplete();
  };
  wd = setTimeout(run, 120_000); // شبكة أمان
  pendingCallback = run;

  doShow().catch((e) => {
    console.error('[AdManager] showThenRun error:', e);
    isShowing = false;
    adState.fullscreenShowing = false;
    isReady = false;
    pendingCallback = null;
    preloadInterstitial();
    run();
  });
}

/** يعرض الإعلان (إن كان مؤهلاً) ثم ينفّذ onComplete بعد إغلاقه، أو فوراً إن لم يُعرض. */
export function showInterstitialThenRun(onComplete: () => void) {
  showThenRun('swipe', onComplete);
}

/**
 * عند فتح ملف شخصي من أي واجهة: يُحتسب كإجراء مستخدم، ويُعرض إعلان إن تحققت
 * الشروط (إجراءان على الأقل + 75ث منذ آخر إعلان + إعلان جاهز + ليس في أول 90ث).
 * يُنفَّذ onComplete بعد الإغلاق أو فوراً إن لم يُعرض شيء.
 */
export function showInterstitialForProfileOpen(onComplete: () => void) {
  actionsSinceAd++;
  showThenRun('profile', onComplete);
}
