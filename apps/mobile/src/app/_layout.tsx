import { colors } from '@janani/shared';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { logger } from '@/lib/log';
import { requestAllAppPermissions } from '@/lib/permissions';
import { prefs } from '@/lib/prefs';
import { SessionProvider } from '@/lib/session';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  // Keys MUST match fontFor / headingFont in @janani/shared (scriptFont resolves to these names).
  // Covers the supported languages: Mukta (Latin + Devanagari = en/hi/mr), Tamil, Baloo2 headings; Kannada uses system font fallback.
  const [fontsLoaded, fontError] = useFonts({
    Mukta: require('../../assets/fonts/Mukta-Regular.ttf'),
    Baloo2: require('../../assets/fonts/Baloo2-SemiBold.ttf'),
    NotoSansTamil: require('../../assets/fonts/NotoSansTamil-Regular.ttf'),
    FlaticonRR: require('../../assets/fonts/uicons-regular-rounded.ttf'),
  });

  const [permsReady, setPermsReady] = useState(() => prefs.permsRequested());

  useEffect(() => {
    if (fontError) logger.warn('app', 'font-load-failed', { error: String(fontError) });
    // Don't trap the mother on the splash if a font fails — fall back to system fonts.
    if (fontsLoaded || fontError) {
      logger.info('app', 'started');
      SplashScreen.hideAsync();
      void requestAllAppPermissions().finally(() => setPermsReady(true));
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;
  if (!permsReady) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.cream, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={colors.saffron} />
      </View>
    );
  }

  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream }, animation: 'fade' }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="welcome/lang" />
        <Stack.Screen name="welcome/consent" />
        <Stack.Screen name="welcome/phone" />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
        <Stack.Screen name="home" options={{ gestureEnabled: false }} />
        <Stack.Screen name="asha" options={{ gestureEnabled: false }} />
        <Stack.Screen name="sos" options={{ gestureEnabled: false, animation: 'slide_from_bottom' }} />
        <Stack.Screen name="debug" options={{ headerShown: true, title: 'Debug' }} />
      </Stack>
    </SessionProvider>
  );
}
