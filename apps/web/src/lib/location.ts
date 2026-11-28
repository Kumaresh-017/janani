import type { Language } from '../i18n';

const HINDI_STATES = new Set([
  'uttar pradesh', 'madhya pradesh', 'bihar', 'rajasthan', 'delhi',
  'haryana', 'uttarakhand', 'jharkhand', 'chhattisgarh', 'himachal pradesh',
]);

function stateToLang(state: string): Language {
  const s = state.toLowerCase();
  if (s.includes('maharashtra')) return 'mr';
  if (s.includes('gujarat')) return 'gu';
  if (s.includes('tamil') || s.includes('tamilnadu') || s.includes('tamil nadu')) return 'ta';
  for (const hs of HINDI_STATES) if (s.includes(hs)) return 'hi';
  return 'en';
}

export async function detectLanguage(): Promise<Language> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve('en'); return; }
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const url = `https://nominatim.openstreetmap.org/reverse?lat=${coords.latitude}&lon=${coords.longitude}&format=json`;
          const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
          const data = await res.json() as { address?: { state?: string } };
          resolve(stateToLang(data.address?.state ?? ''));
        } catch {
          resolve('en');
        }
      },
      () => resolve('en'),
      { timeout: 8000 },
    );
  });
}
