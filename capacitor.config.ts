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
    androidScheme: 'https',
    cleartext: false,
    // Exact hosts only: canonical site, the legacy Pages redirect host, the
    // GitHub Pages OTA host still used by installed APKs, Firebase Auth and
    // Google sign-in. No wildcard navigation inside the WebView.
    allowNavigation: [
      'dawaya.online',
      'www.dawaya.online',
      'dawaya.pages.dev',
      'mmo277.github.io',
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
      iconColor: '#00BFD0',
    },
    SplashScreen: {
      launchShowDuration: 1800,
      launchAutoHide: true,
      backgroundColor: '#101E36',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#101E36',
    },
  },
};

export default config;
