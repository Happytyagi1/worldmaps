// Cloudflare Web Analytics: visitor counts with no cookies, set in src/analytics.json:
//   { "cloudflareToken": "0123456789abcdef0123456789abcdef" }
// Empty (the default): nothing is loaded and no request leaves the page.
// With a token: every page loads Cloudflare's beacon, which reports the page view (address,
// referrer, browser, load time) to Cloudflare. It sets no cookies and stores nothing on the device.
// It starts only on the live site (worldmaps.site), so tests, previews and the dev server never
// count as visits. The maps and the home page start it from their own script (src/analytics.js),
// so it also works under the AdSense CSP ('strict-dynamic'); the text pages get a small inline
// script, allowed by its hash.
import { createHash } from 'node:crypto';

export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';
export const BEACON_HOST = 'https://static.cloudflareinsights.com';
export const REPORT_HOST = 'https://cloudflareinsights.com';

const TOKEN = /^[0-9a-f]{32}$/;

// { token, on } from src/analytics.json, checked.
export function analyticsConfig(json) {
  const token = typeof json?.cloudflareToken === 'string' ? json.cloudflareToken.trim() : '';
  if (token && !TOKEN.test(token)) throw new Error(`src/analytics.json cloudflareToken must be the 32-character token from Cloudflare, not "${token}"`);
  return { token, on: Boolean(token) };
}

// The live site's addresses (the same test is in src/analytics.js).
export const LIVE_HOST = /^(www\.)?worldmaps\.site$/;

// For pages without a script of their own (the text pages): an inline script that loads the
// beacon on the live site, and the CSP sources it needs. Empty without a token.
export function textPageAnalytics(analytics) {
  if (!analytics?.on) return { tag: '', script: [], connect: [] };
  const js = `(function(){if(!${LIVE_HOST}.test(location.hostname))return;var s=document.createElement('script');s.defer=true;s.src='${BEACON_SRC}';s.setAttribute('data-cf-beacon','{"token":"${analytics.token}","spa":false}');document.head.appendChild(s)})();`;
  const hash = `'sha256-${createHash('sha256').update(js, 'utf8').digest('base64')}'`;
  return { tag: `<script>${js}</script>`, script: [hash, BEACON_HOST], connect: [REPORT_HOST] };
}
