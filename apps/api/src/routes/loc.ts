import { randomBytes } from 'node:crypto';
import { contentLang, isLangCode, signText, type LangCode, type ReviewedLang } from '@janani/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { readLocToken } from '../lib/locToken.js';

/**
 * GET /loc/:token: the live-location page sent by SMS to her ASHA and family. Public (the token
 * is the key), works on any smartphone browser, no app or login. Shows her first name, what is
 * happening and a map (OpenStreetMap + Leaflet, no API key), refreshing every 10 s.
 * The link dies when the SOS is resolved or after LOC_TOKEN_TTL_MIN. Never indexed or cached.
 */
const T: Record<ReviewedLang, Record<string, string>> = {
  en: { title: 'Janani SOS', live: 'Live location', updated: 'Updated', ago: 'min ago', now: 'just now', approx: 'Location not shared yet. Showing near her home.', none: 'Location not shared yet.', directions: 'Directions', call108: 'Call 108', expired: 'This link has expired.', resolved: 'She is safe. This SOS is closed.', coming: 'Her ASHA is on the way.', accuracy: 'within' },
  ta: { title: 'ஜனனி SOS', live: 'இப்போ இருக்குற இடம்', updated: 'புதுப்பிச்சது', ago: 'நிமிஷம் முன்னாடி', now: 'இப்போ தான்', approx: 'இடம் இன்னும் வரல. வீட்டுப் பக்கம் காட்டுறேன்.', none: 'இடம் இன்னும் வரல.', directions: 'வழி காட்டு', call108: '108க்கு கூப்பிடு', expired: 'இந்த லிங்க் முடிஞ்சு போச்சு.', resolved: 'அவங்க பத்திரமா இருக்காங்க. இந்த SOS முடிஞ்சது.', coming: 'ஆஷா அக்கா வந்துகிட்டு இருக்காங்க.', accuracy: 'சுமார்' },
  hi: { title: 'जननी SOS', live: 'लाइव लोकेशन', updated: 'अपडेट', ago: 'मिनट पहले', now: 'अभी', approx: 'लोकेशन अभी नहीं मिली। उनके घर के पास दिखा रहे हैं।', none: 'लोकेशन अभी नहीं मिली।', directions: 'रास्ता देखें', call108: '108 पर कॉल करें', expired: 'यह लिंक अब काम नहीं करता।', resolved: 'वह सुरक्षित हैं। यह SOS बंद हो गया।', coming: 'आशा दीदी रास्ते में हैं।', accuracy: 'लगभग' },
  mr: { title: 'जननी SOS', live: 'लाइव्ह ठिकाण', updated: 'अपडेट', ago: 'मिनिटांपूर्वी', now: 'आत्ताच', approx: 'ठिकाण अजून मिळालं नाही. त्यांच्या घराजवळ दाखवत आहोत.', none: 'ठिकाण अजून मिळालं नाही.', directions: 'रस्ता पाहा', call108: '108 ला फोन करा', expired: 'ही लिंक आता चालत नाही.', resolved: 'त्या सुरक्षित आहेत. हे SOS बंद झालं.', coming: 'आशा ताई येत आहेत.', accuracy: 'सुमारे' },
  kn: { title: 'ಜನನಿ SOS', live: 'ಲೈವ್ ಸ್ಥಳ', updated: 'ನವೀಕರಿಸಲಾಗಿದೆ', ago: 'ನಿಮಿಷ ಹಿಂದೆ', now: 'ಈಗಷ್ಟೇ', approx: 'ಸ್ಥಳ ಇನ್ನೂ ಹಂಚಿಕೊಂಡಿಲ್ಲ. ಅವರ ಮನೆಯ ಹತ್ತಿರ ತೋರಿಸಲಾಗುತ್ತಿದೆ.', none: 'ಸ್ಥಳ ಇನ್ನೂ ಹಂಚಿಕೊಂಡಿಲ್ಲ.', directions: 'ದಾರಿ ನೋಡಿ', call108: '108 ಕರೆ ಮಾಡಿ', expired: 'ಈ ಲಿಂಕ್ ಅವಧಿ ಮುಗಿದಿದೆ.', resolved: 'ಅವರು ಸುರಕ್ಷಿತರಾಗಿದ್ದಾರೆ. ಈ SOS ಮುಚ್ಚಲಾಗಿದೆ.', coming: 'ಆಶಾ ಅಕ್ಕ ಬರುತ್ತಿದ್ದಾರೆ.', accuracy: 'ಸುಮಾರು' },
};

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!);

function secure(reply: FastifyReply, nonce?: string) {
  reply
    .header('cache-control', 'no-store')
    .header('x-robots-tag', 'noindex, nofollow')
    // Only our origin leaves the page (map tiles need a referrer); the token in the path does not.
    .header('referrer-policy', 'strict-origin')
    .header('x-content-type-options', 'nosniff')
    .header('x-frame-options', 'DENY');
  if (nonce) {
    reply.header('content-security-policy', [
      "default-src 'none'",
      `script-src 'nonce-${nonce}' https://unpkg.com`,
      "style-src 'unsafe-inline' https://unpkg.com",
      'img-src data: https://*.tile.openstreetmap.org https://unpkg.com',
      "connect-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join('; '));
  }
}

export async function locRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  // Public routes: anyone holding the link, no login. Key the limit by client IP only, so a
  // random Authorization header can't open a fresh per-token bucket and bypass the limit.
  const limit = { rateLimit: { max: 60, timeWindow: '1 minute', keyGenerator: (req: FastifyRequest) => `ip:${req.ip}` } };
  const Params = z.object({ token: z.string().max(120) });
  const Query = z.object({ l: z.string().max(5).optional() });

  async function data(token: string, lang: LangCode) {
    const store = app.deps.sosStore;
    const check = readLocToken(app.config.LOC_TOKEN_SECRET, token);
    if (!check.ok || !store) return { state: 'expired' as const };
    const row = await store.get(check.sosId);
    if (!row) return { state: 'expired' as const };
    if (row.status === 'resolved') return { state: 'resolved' as const };
    // The signed token has its own expiry, but the row's token_expires_at is the source of truth
    // (a resolve sets it to now): honour it so a still-valid-looking token stops working.
    if (row.token_expires_at && Date.parse(row.token_expires_at) <= Date.now()) return { state: 'expired' as const };
    const [ping, ctx] = await Promise.all([store.latestPing(row.id), store.context(row.mother_id)]);
    const at = ping ?? (row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng, accuracy: row.accuracy_m, at: row.created_at } : null);
    const home = !at && ctx?.mother.lat != null && ctx.mother.lng != null ? { lat: ctx.mother.lat, lng: ctx.mother.lng } : null;
    return {
      state: 'live' as const,
      // First name only: the page is reachable by anyone holding the link.
      name: (ctx?.mother.name ?? '').split(' ')[0] ?? '',
      sign: signText(row.category, lang),
      lat: at?.lat ?? home?.lat ?? null,
      lng: at?.lng ?? home?.lng ?? null,
      accuracy: at?.accuracy ?? null,
      at: at?.at ?? null,
      approx: !at && !!home,
      coming: row.status === 'acked',
    };
  }

  r.get('/loc/:token/data', { config: limit, schema: { params: Params, querystring: Query } }, async (req, reply) => {
    secure(reply);
    const lang: LangCode = req.query.l && isLangCode(req.query.l) ? req.query.l : 'en';
    return data(req.params.token, lang);
  });

  r.get('/loc/:token', { config: limit, schema: { params: Params, querystring: Query } }, async (req, reply) => {
    const lang: LangCode = req.query.l && isLangCode(req.query.l) ? req.query.l : 'en';
    const t = T[contentLang(lang)];
    const d = await data(req.params.token, lang);
    // Demo safety: on stage this button rings the demo phone, never the real 108.
    const callNumber = app.config.DEMO_MODE && app.config.DEMO_EMERGENCY_NUMBER ? app.config.DEMO_EMERGENCY_NUMBER : '108';
    const nonce = randomBytes(16).toString('base64');
    secure(reply, nonce);
    reply.type('text/html; charset=utf-8');
    const shell = (body: string, head = '') => `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(t.title!)}</title>${head}
<style>
body{margin:0;font-family:system-ui,-apple-system,"Noto Sans",sans-serif;background:#FFF7EE;color:#1B2B4B}
header{background:#C62828;color:#fff;padding:14px 16px}header h1{margin:0;font-size:22px}header p{margin:4px 0 0;font-size:18px}
#map{height:58vh;border-bottom:1px solid #eadfd2}.row{display:flex;gap:10px;padding:12px 16px}
a.btn{flex:1;text-align:center;padding:14px;border-radius:12px;font-weight:700;font-size:18px;text-decoration:none}
a.go{background:#1F6FEB;color:#fff}a.call{background:#2E7D32;color:#fff}.meta{padding:0 16px;font-size:16px;color:#4a5568}
.note{margin:12px 16px;padding:12px;border-radius:12px;background:#FFF1D6}.done{margin:40px 16px;font-size:22px;text-align:center}
</style></head><body>${body}</body></html>`;
    if (d.state !== 'live') {
      return shell(`<header><h1>${esc(t.title!)}</h1></header><p class="done">${esc(d.state === 'resolved' ? t.resolved! : t.expired!)}</p>`);
    }
    const head = `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin="" nonce="${nonce}"></script>`;
    const body = `<header><h1>🆘 ${esc(d.name)}</h1><p>${esc(d.sign)}</p></header>
<div id="map"></div>
<p class="meta" id="meta"></p>
<p class="note" id="note" hidden></p>
<div class="row"><a class="btn go" id="go" href="#" target="_blank" rel="noopener">${esc(t.directions!)}</a><a class="btn call" href="tel:${esc(callNumber)}">${esc(t.call108!)}</a></div>
<script nonce="${nonce}">
(function(){
  var T=${JSON.stringify(t).replace(/</g, '\\u003c')};
  var first=${JSON.stringify(d).replace(/</g, '\\u003c')};
  var url=location.pathname+'/data'+location.search;
  var map=L.map('map',{zoomControl:true}).setView([20.6,78.9],5);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
  var pin=null,ring=null,centred=false;
  function show(d){
    if(d.state!=='live'){document.body.innerHTML='<header><h1>'+T.title+'</h1></header><p class="done">'+(d.state==='resolved'?T.resolved:T.expired)+'</p>';clearInterval(timer);return;}
    var note=document.getElementById('note');
    var msgs=[];if(d.approx)msgs.push(T.approx);else if(d.lat==null)msgs.push(T.none);if(d.coming)msgs.push(T.coming);
    note.hidden=!msgs.length;note.textContent=msgs.join(' ');
    if(d.lat==null)return;
    var ll=[d.lat,d.lng];
    if(!pin){pin=L.marker(ll).addTo(map);}else{pin.setLatLng(ll);}
    if(d.accuracy){if(!ring){ring=L.circle(ll,{radius:d.accuracy,color:'#C62828',weight:1,fillOpacity:.1}).addTo(map);}else{ring.setLatLng(ll);ring.setRadius(d.accuracy);}}
    if(!centred){map.setView(ll,d.approx?14:16);centred=true;}
    document.getElementById('go').href='https://www.google.com/maps/dir/?api=1&destination='+d.lat+','+d.lng;
    var m='';if(d.at){var mins=Math.round((Date.now()-Date.parse(d.at))/60000);m=T.updated+': '+(mins<1?T.now:mins+' '+T.ago);}
    if(d.accuracy)m+=(m?' · ':'')+T.accuracy+' '+Math.round(d.accuracy)+' m';
    document.getElementById('meta').textContent=m;
  }
  show(first);
  var timer=setInterval(function(){fetch(url,{cache:'no-store'}).then(function(r){return r.json();}).then(show).catch(function(){});},10000);
})();
</script>`;
    return shell(body, head);
  });
}
