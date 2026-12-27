export interface CapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  bundledWebRuntime?: boolean;
  server?: {
    url?: string;
    androidScheme?: string;
    cleartext?: boolean;
    allowNavigation?: string[];
  };
  android?: {
    overrideUserAgent?: string;
    allowMixedContent?: boolean;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  plugins?: Record<string, any>;
}

const config: CapacitorConfig = {
  appId: 'com.dawaya.health',
  appName: 'DAWAYA | دوايا',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    // Single origin, online AND offline: the app always opens
    // https://dawaya.online. Online that is the latest live version; offline
    // the service worker on that same origin serves the last version the
    // customer opened online, with the same login session and medicine DB.
    // The bundled webDir is only a first-install emergency shell for a
    // device that has never opened the app online.
    url: 'https://dawaya.online',
    androidScheme: 'https',
    cleartext: false,
    // Exact hosts only: canonical live site, its Pages host, Firebase Auth
    // and Google sign-in. No wildcard navigation; every other link opens
    // outside the app (see MainActivity allowlist in build-apk.yml).
    allowNavigation: [
      'dawaya.online',
      'www.dawaya.online',
      'dawaya.pages.dev',
      'dawaya-343f8.firebaseapp.com',
      'accounts.google.com',
      'apis.google.com',
    ],
  },
  android: {
    overrideUserAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    allowMixedContent: false,
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_launcher',
      iconColor: '#A63D21',
    },
    SplashScreen: {
      launchShowDuration: 1800,
      launchAutoHide: true,
      backgroundColor: '#FBF3E9',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#FBF3E9',
    },
  },
};

export default config;
