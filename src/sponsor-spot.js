// The "Sponsor of the day" spot and the "Buy me a coffee" link, shared by the home page and the
// three maps. Both read src/sponsors.json (embedded in each page as #sponsors); see the notes
// above that block in src/index.template.html.

// Wording when nobody has booked today (sponsors.json "contact.text" replaces it).
export const VACANT = 'This spot is available: sponsor World Maps';
export const SPONSOR_TAG = '★ Sponsor of the day · Sponsored';

export function safeUrl(url, httpsOnly) {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || (!httpsOnly && u.protocol === 'http:') ? u.href : null;
  } catch { return null; }
}

// The sponsor contact link: https:// or mailto: only.
export function contactUrl(url) {
  if (typeof url === 'string' && /^mailto:[^\s@<>"]+@[^\s@<>"]+$/i.test(url.trim())) return url.trim();
  return safeUrl(url, true);
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Today's sponsor for this page, or null. A schedule entry shows on every page unless its
// "map" limits it to one ("home", "companies", "movies" or "people").
export function todaysSponsor(sponsors, pageKey) {
  const list = Array.isArray(sponsors?.schedule) ? sponsors.schedule : [];
  const s = list.find((x) => x && (!x.map || x.map === pageKey) && x.date === todayKey() && typeof x.name === 'string' && x.name.trim());
  if (!s) return null;
  return {
    entry: s,
    name: s.name.trim().slice(0, 80),
    tagline: typeof s.tagline === 'string' ? s.tagline.trim().slice(0, 140) : '',
    url: safeUrl(s.website, true)
  };
}

// Fills #sponsor. sponsor: from todaysSponsor (url may be filled in by the caller);
// onShow (optional): a "Show on map" button that runs it.
export function renderSponsor(box, body, sponsors, pageKey, sponsor, onShow) {
  body.replaceChildren();
  const link = (text, url, sponsored) => {
    const a = el('a', 'sp-btn', text);
    a.href = url;
    a.target = '_blank';
    a.rel = sponsored ? 'sponsored noopener noreferrer' : 'noopener noreferrer';
    return a;
  };
  if (sponsor) {
    box.classList.add('active');
    body.append(el('strong', 'sp-name', sponsor.name));
    if (sponsor.tagline) body.append(el('span', 'sp-tag', sponsor.tagline));
    const btns = el('div', 'sp-btns');
    if (onShow) {
      const b = el('button', 'sp-btn', 'Show on map');
      b.type = 'button';
      b.addEventListener('click', onShow);
      btns.append(b);
    }
    if (sponsor.url) btns.append(link('Visit ↗', sponsor.url, true));
    if (btns.childElementCount) body.append(btns);
  } else {
    box.classList.add('vacant');
    const contact = sponsors?.contact || {};
    // contact.text (optional) replaces the wording on every page; contact.texts.movies etc. on one page.
    const own = contact.texts?.[pageKey] ?? contact.text;
    body.append(el('span', 'sp-tag', typeof own === 'string' && own.trim() ? own.trim().slice(0, 140) : VACANT));
    const url = contactUrl(contact.url);
    const btns = el('div', 'sp-btns');
    if (url) {
      const a = link('Contact us', url, false);
      if (url.startsWith('mailto:')) { a.removeAttribute('target'); a.removeAttribute('rel'); }
      btns.append(a);
    } else {
      const b = el('button', 'sp-btn', 'Contact us');
      b.type = 'button';
      b.disabled = true;
      b.title = 'No contact address set yet';
      btns.append(b);
    }
    body.append(btns);
    showAd(box, body, sponsors?.adsense);
  }
  box.hidden = false;
}

// "Buy me a coffee" link, from sponsors.json "support": { text, url } (an https:// page).
export function renderSupport(a, sponsors) {
  const s = sponsors?.support;
  if (!a || !s) return;
  const text = typeof s.text === 'string' && s.text.trim() ? s.text.trim().slice(0, 40) : 'Buy me a coffee';
  a.querySelector('.support-text').textContent = text;
  const url = safeUrl(s.url, true);
  if (url) {
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  } else {
    a.classList.add('off');
    a.setAttribute('aria-disabled', 'true');
    a.title = 'No support link set yet';
  }
  a.hidden = false;
}

// AdSense (sponsors.json "adsense": { client, slot }; see scripts/ads.mjs): on days with no
// booked sponsor, one small ad unit in the spot, labelled "Advertisement". The ad script loads
// only after the page has loaded, when the browser is idle, so the globe draws first. If the
// script fails or no ad fills, the ad is removed and the spot shows its usual text again.
const AD_SRC = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
let adScript = null;
function showAd(box, body, cfg) {
  const client = typeof cfg?.client === 'string' ? cfg.client.trim() : '';
  const slot = typeof cfg?.slot === 'string' ? cfg.slot.trim() : '';
  if (!/^ca-pub-\d{10,20}$/.test(client) || !/^\d{6,20}$/.test(slot)) return;
  const label = box.querySelector('.sp-label');
  const before = label ? [...label.childNodes].map((n) => n.cloneNode(true)) : [];
  const aria = box.getAttribute('aria-label');
  // The contact button stays, as a quiet "Advertise here".
  const contact = body.querySelector('.sp-btn');
  const contactText = contact?.textContent;
  if (contact) contact.textContent = 'Advertise here';
  const ins = el('ins', 'adsbygoogle sp-ad');
  ins.dataset.adClient = client;
  ins.dataset.adSlot = slot;
  body.prepend(ins);
  box.classList.add('with-ad');
  if (label) label.replaceChildren('Advertisement');
  box.setAttribute('aria-label', 'Advertisement');
  let done = false;
  const undo = () => {
    if (done) return;
    done = true;
    ins.remove();
    box.classList.remove('with-ad');
    if (label) label.replaceChildren(...before);
    if (aria) box.setAttribute('aria-label', aria);
    if (contact) contact.textContent = contactText;
  };
  new MutationObserver(() => { if (ins.dataset.adStatus === 'unfilled') undo(); })
    .observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
  const start = () => {
    if (done) return;
    if (!adScript) {
      adScript = document.createElement('script');
      adScript.async = true;
      adScript.crossOrigin = 'anonymous';
      adScript.src = `${AD_SRC}?client=${encodeURIComponent(client)}`;
      document.head.append(adScript);
    }
    adScript.addEventListener('error', undo);
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { undo(); }
  };
  const idle = () => (window.requestIdleCallback ? requestIdleCallback(start, { timeout: 3000 }) : setTimeout(start, 1));
  if (document.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true });
}
