/// <reference types="node" />
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { AndroidConfig, withAndroidManifest } from 'expo/config-plugins';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Build-time config. Env comes from the ONE root .env (apps/mobile/.env is a link to it).
 * Non-EXPO_PUBLIC values (GOOGLE_SERVICES_JSON, APP_VARIANT) are read here
 * and are NOT bundled into the JS. Never copy a secret into `extra`.
 */
const variant = process.env.APP_VARIANT ?? 'development';
// Expo project (expo.dev), linked with `eas init`. Public id, not a secret; needed for push tokens.
const EAS_PROJECT_ID = '5c4e972f-c067-4393-8b47-26532e5c372e';
const googleServicesPath = process.env.GOOGLE_SERVICES_JSON || '../../credentials/google-services.json';
// Only wire Firebase in once the file exists, so builds work before Firebase is set up.
const googleServicesFile = existsSync(resolve(__dirname, googleServicesPath)) ? googleServicesPath : undefined;

export default ({ config }: ConfigContext): ExpoConfig =>
  withAndroidManifest(
    {
      ...config,
  name: 'Janani',
  slug: 'janani',
  owner: 'kumaresh2001s-team',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'janani',
  userInterfaceStyle: 'light',
  backgroundColor: '#FFF7EE',
  ios: {
    bundleIdentifier: 'com.janani.app',
    supportsTablet: false,
    infoPlist: {
      NSMicrophoneUsageDescription: 'Janani listens when you tap the mic so you can talk instead of typing.',
      NSLocationWhenInUseUsageDescription: 'Janani uses your location to find your village, and shares it with your ASHA and family only when you press SOS.',
      NSContactsUsageDescription: 'Pick the person Janani should call if you need help.',
      NSCameraUsageDescription: 'Take a photo of your MCP card or reports to share with your ASHA.',
      NSPhotoLibraryUsageDescription: 'Choose a photo of your MCP card or reports to share with your ASHA.',
      NSAppTransportSecurity: {
        NSAllowsLocalNetworking: true,
      },
    },
  },
  android: {
    package: 'com.janani.app',
    adaptiveIcon: {
      backgroundColor: '#FFF7EE',
      foregroundImage: './assets/images/adaptive-foreground.png',
    },
    ...(googleServicesFile ? { googleServicesFile } : {}),
    predictiveBackGestureEnabled: false,
    // SOS (modules/janani-telephony): SMS from her SIM with no internet, and a direct call to 108.
    // Asked for after consent, on her first Home; the APK is sideloaded with adb (docs/setup.md).
    permissions: ['android.permission.SEND_SMS', 'android.permission.CALL_PHONE', 'android.permission.POST_NOTIFICATIONS', 'android.permission.READ_PHONE_NUMBERS', 'android.permission.READ_PHONE_STATE'],
    // Added by plugins but never used: Janani only reads one contact and keeps photos in its cache.
    blockedPermissions: ['android.permission.WRITE_CONTACTS', 'android.permission.WRITE_EXTERNAL_STORAGE'],
  },
  plugins: [
    'expo-router',
    ['expo-audio', { microphonePermission: 'Janani listens when you tap the mic so you can talk instead of typing.' }],
    'expo-sqlite',
    ['expo-notifications', { color: '#F08A1C' }],
    'expo-localization',
    ['expo-location', { locationWhenInUsePermission: 'Janani uses your location to find your village, and shares it with your ASHA and family only when you press SOS.' }],
    ['expo-contacts', { contactsPermission: 'Pick the person Janani should call if you need help.' }],
    ['expo-image-picker', {
      cameraPermission: 'Take a photo of your MCP card or reports to share with your ASHA.',
      photosPermission: 'Choose a photo of your MCP card or reports to share with your ASHA.',
      // Leave microphonePermission unset: `false` here blocks RECORD_AUDIO for the whole app (the mic).
    }],
    [
      'expo-splash-screen',
      { backgroundColor: '#FFF7EE', image: './assets/images/splash.png', imageWidth: 160 },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  extra: {
    variant,
    eas: { projectId: EAS_PROJECT_ID },
  },
    },
    (mod) => {
      const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
      app.$['android:usesCleartextTraffic'] = 'true';
      return mod;
    },
  );
