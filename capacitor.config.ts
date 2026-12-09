import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId:   'com.zawaj.ai',
  appName: 'ZAWAJ AI',
  webDir:  'out',

  android: {
    backgroundColor: '#080008',
  },

  plugins: {
    Browser: {
      presentationStyle: 'popover',
    },

    // ✅ شاشة البداية: خلفية داكنة مطابقة للتطبيق، تُخفى تلقائياً بحدّ أقصى 2.5 ثانية
    //    (ويُخفيها التطبيق فور جاهزيته عبر SplashScreen.hide() في ClientLayout)
    SplashScreen: {
      launchAutoHide:          true,
      launchShowDuration:      2000,
      launchFadeOutDuration:   250,
      backgroundColor:         '#080008',
      androidSplashResourceName: 'splash',
      androidScaleType:        'FIT_XY',
      showSpinner:             false,
    },

    StatusBar: {
      overlaysWebView: false,
      backgroundColor: '#080008',
      style:           'DARK',
    },

    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
