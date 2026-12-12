import type { LangCode, ReviewedLang } from './langs';
import { contentLang } from './langs';

/**
 * Text messages Janani sends (Twilio, or the phone's own SMS when offline). Short: one SMS
 * segment where possible. Indic scripts use UCS-2, 70 characters a segment.
 */
const CONTACT_ADDED: Record<ReviewedLang, string> = {
  en: '{mother} added you in Janani as the person to call if she needs help in her pregnancy.',
  kn: '{mother} ತನ್ನ ಗರ್ಭಾವಸ್ಥೆಯಲ್ಲಿ ಸಹಾಯ ಬೇಕಾದರೆ ಕರೆ ಮಾಡಲು ಜನನಿ ಆ್ಯಪ್‌ನಲ್ಲಿ ನಿಮ್ಮನ್ನು ಸೇರಿಸಿದ್ದಾರೆ.',
  ta: '{mother} தன் கர்ப்ப காலத்துல உதவி தேவைப்பட்டா உங்கள கூப்பிட ஜனனி ஆப்ல சேர்த்திருக்காங்க.',
  hi: '{mother} ने आपको जननी ऐप में जोड़ा है। गर्भावस्था में मदद चाहिए होगी तो आपको बताया जाएगा।',
  mr: '{mother} यांनी तुम्हाला जननी ॲपमध्ये जोडलं आहे. गरोदरपणात मदत लागली तर तुम्हाला कळवलं जाईल.',
};

export function contactAddedSms(lang: LangCode, mother: string): string {
  return CONTACT_ADDED[contentLang(lang)].replace('{mother}', mother);
}

// ── SOS ─────────────────────────────────────────────────────────────────────
// {mother} her name · {sign} what is happening (sos.cat.*) · {link} live-location page
// The ASHA's message is in the ASHA's language; her family's in the mother's.

const SOS_ASHA: Record<ReviewedLang, string> = {
  en: 'URGENT Janani SOS: {mother} – {sign}. Live location: {link}',
  kn: 'ತುರ್ತು – ಜನನಿ SOS: {mother} – {sign}. ಲೈವ್ ಸ್ಥಳ: {link}',
  ta: 'அவசரம் – ஜனனி SOS: {mother} – {sign}. இருக்குற இடம்: {link}',
  hi: 'तुरंत – जननी SOS: {mother} – {sign}। लोकेशन: {link}',
  mr: 'तातडीचे – जननी SOS: {mother} – {sign}. ठिकाण: {link}',
};

const SOS_CONTACT: Record<ReviewedLang, string> = {
  en: 'URGENT: {mother} needs help – {sign}. Her ASHA has been told. Call 108. Location: {link}',
  kn: 'ತುರ್ತು: {mother} ಅವರಿಗೆ ಸಹಾಯ ಬೇಕು – {sign}. ಆಶಾಗೆ ತಿಳಿಸಲಾಗಿದೆ. 108ಕ್ಕೆ ಕರೆ ಮಾಡಿ. ಸ್ಥಳ: {link}',
  ta: 'அவசரம்: {mother}க்கு உதவி தேவை – {sign}. ஆஷாவுக்கு சொல்லியாச்சு. 108க்கு கூப்பிடுங்க. இடம்: {link}',
  hi: 'तुरंत: {mother} को मदद चाहिए – {sign}। आशा को बता दिया है। 108 पर कॉल करें। लोकेशन: {link}',
  mr: 'तातडीचे: {mother} यांना मदत हवी आहे – {sign}. आशाला कळवलं आहे. 108 ला फोन करा. ठिकाण: {link}',
};

const SOS_OK: Record<ReviewedLang, string> = {
  en: '{mother} is okay. The SOS was pressed by mistake. – Janani',
  kn: '{mother} ಚೆನ್ನಾಗಿದ್ದಾರೆ. SOS ತಪ್ಪಾಗಿ ಒತ್ತಲಾಗಿತ್ತು. – ಜನನಿ',
  ta: '{mother} நல்லா இருக்காங்க. SOS தெரியாம அழுத்திட்டாங்க. – ஜனனி',
  hi: '{mother} ठीक हैं। SOS गलती से दब गया था। – जननी',
  mr: '{mother} ठीक आहेत. SOS चुकून दाबलं गेलं. – जननी',
};

// Sent from HER phone's SIM when there is no internet, so it reads in the first person.
const SOS_SIM: Record<ReviewedLang, string> = {
  en: 'URGENT: I need help – {sign}. Please come or call 108. {where}– {mother} (Janani)',
  kn: 'ತುರ್ತು: ನನಗೆ ಸಹಾಯ ಬೇಕು – {sign}. ದಯವಿಟ್ಟು ಬನ್ನಿ ಅಥವಾ 108ಕ್ಕೆ ಕರೆ ಮಾಡಿ. {where}– {mother} (ಜನನಿ)',
  ta: 'அவசரம்: எனக்கு உதவி வேணும் – {sign}. வாங்க, இல்லனா 108க்கு கூப்பிடுங்க. {where}– {mother} (ஜனனி)',
  hi: 'तुरंत: मुझे मदद चाहिए – {sign}। आइए या 108 पर कॉल करें। {where}– {mother} (जननी)',
  mr: 'तातडीचे: मला मदत हवी आहे – {sign}. या किंवा 108 ला फोन करा. {where}– {mother} (जननी)',
};
const WHERE: Record<ReviewedLang, string> = { en: 'Location', kn: 'ಸ್ಥಳ', ta: 'இடம்', hi: 'लोकेशन', mr: 'ठिकाण' };

const put = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m);

export function sosAshaSms(lang: LangCode, mother: string, sign: string, link: string): string {
  return put(SOS_ASHA[contentLang(lang)], { mother, sign, link });
}
export function sosContactSms(lang: LangCode, mother: string, sign: string, link: string): string {
  return put(SOS_CONTACT[contentLang(lang)], { mother, sign, link });
}
export function sosOkSms(lang: LangCode, mother: string): string {
  return put(SOS_OK[contentLang(lang)], { mother });
}
/** Offline SMS from her own SIM. `at` is her last-known position, if any (a plain map link: no server needed). */
export function sosSimSms(lang: LangCode, mother: string, sign: string, at?: { lat: number; lng: number } | null): string {
  const l = contentLang(lang);
  const where = at ? `${WHERE[l]}: https://maps.google.com/?q=${at.lat.toFixed(5)},${at.lng.toFixed(5)} ` : '';
  return put(SOS_SIM[l], { mother, sign, where });
}

// ── ASHA invite and chat fallback ───────────────────────────────────────────

const INVITE: Record<ReviewedLang, string> = {
  en: 'Namaste {mother}. Your ASHA {asha} added you to Janani, a free voice helper for your pregnancy. Install it and log in with this number.',
  kn: 'ನಮಸ್ಕಾರ {mother}. ನಿಮ್ಮ ಆಶಾ {asha} ನಿಮ್ಮನ್ನು ಜನನಿ ಆ್ಯಪ್‌ನಲ್ಲಿ ಸೇರಿಸಿದ್ದಾರೆ. ಇದು ಉಚಿತ. ಇದೇ ನಂಬರ್‌ನಿಂದ ಲಾಗಿನ್ ಆಗಿ.',
  ta: 'வணக்கம் {mother}. உங்க ஆஷா {asha} உங்கள ஜனனி ஆப்ல சேர்த்திருக்காங்க. இலவசம். இந்த நம்பர்ல உள்ள வாங்க.',
  hi: 'नमस्ते {mother}। आपकी आशा {asha} ने आपको जननी ऐप में जोड़ा है। यह मुफ़्त है। इसी नंबर से लॉगिन करें।',
  mr: 'नमस्कार {mother}. तुमच्या आशा {asha} यांनी तुम्हाला जननी ॲपमध्ये जोडलं आहे. हे मोफत आहे. याच नंबरने लॉगिन करा.',
};
export function inviteSms(lang: LangCode, mother: string, asha: string): string {
  return INVITE[contentLang(lang)].replace('{mother}', mother).replace('{asha}', asha);
}

const CHAT_URGENT: Record<ReviewedLang, string> = {
  en: 'Janani: {from} sent you an urgent message: {text}',
  kn: 'ಜನನಿ: {from} ತುರ್ತು ಸಂದೇಶ ಕಳುಹಿಸಿದ್ದಾರೆ: {text}',
  ta: 'ஜனனி: {from} அவசர செய்தி அனுப்பியிருக்காங்க: {text}',
  hi: 'जननी: {from} ने ज़रूरी संदेश भेजा है: {text}',
  mr: 'जननी: {from} यांनी तातडीचा संदेश पाठवला आहे: {text}',
};
export function chatUrgentSms(lang: LangCode, from: string, text: string): string {
  return CHAT_URGENT[contentLang(lang)].replace('{from}', from).replace('{text}', text.slice(0, 200));
}
