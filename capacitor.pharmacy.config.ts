import type { CapacitorConfig } from '@capacitor/cli';

// دوايا صيدليات — تطبيق الصيدليات الشريكة من نفس كود الويب.
// أي تحديث في الموقع/الكود يوصل للتطبيق بعد cap sync، والتطبيقان
// على نفس Firebase والحساب والأدوار.
const config: CapacitorConfig = {
  appId: 'online.dawaya.pharmacy',
  appName: 'دوايا صيدليات',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#101E36',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#101E36',
    },
  },
};

export default config;
