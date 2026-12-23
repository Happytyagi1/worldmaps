// Cloudflare Web Analytics (src/analytics.json, see scripts/analytics.mjs): counts the visit,
// with no cookies. The build puts the token in the page's #sponsors block as analytics.cloudflare.
// It runs only on the live site, so tests and local previews never count as visits. The beacon
// loads after the page has loaded, so it never slows the globe down.
const SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

export function startAnalytics(cfg) {
  const token = typeof cfg?.cloudflare === 'string' ? cfg.cloudflare.trim() : '';
  if (!/^[0-9a-f]{32}$/.test(token) || !/^(www\.)?worldmaps\.site$/.test(location.hostname)) return;
  const go = () => {
    const s = document.createElement('script');
    s.defer = true;
    s.src = SRC;
    s.dataset.cfBeacon = JSON.stringify({ token, spa: false });
    document.head.append(s);
  };
  if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
}
