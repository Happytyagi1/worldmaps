// Google AdSense in the "Sponsor of the day" spot, set in src/sponsors.json:
//   "adsense": { "client": "ca-pub-1234567890123456", "slot": "1234567890" }
// Both empty (the default): no ads, no Google requests, the strict CSP is unchanged.
// client only: the site can be reviewed by AdSense (meta tag + /ads.txt), still no ads shown.
// client and slot: on days with no booked sponsor, the spot shows one small ad unit
// (src/sponsor-spot.js); if no ad fills, it shows the usual "This spot is available" text.

import { BEACON_HOST, REPORT_HOST } from './analytics.mjs';

const CLIENT = /^ca-pub-\d{10,20}$/;
const SLOT = /^\d{6,20}$/;

// The adsense settings from sponsors.json, checked: { client, slot, on } (on: an ad unit is set).
export function adsConfig(sponsors) {
  const a = sponsors?.adsense || {};
  const client = typeof a.client === 'string' ? a.client.trim() : '';
  const slot = typeof a.slot === 'string' ? a.slot.trim() : '';
  if (client && !CLIENT.test(client)) throw new Error(`sponsors.json adsense.client must look like ca-pub-1234567890123456, not "${client}"`);
  if (slot && !SLOT.test(slot)) throw new Error(`sponsors.json adsense.slot must be the ad unit's number, not "${slot}"`);
  if (slot && !client) throw new Error('sponsors.json adsense.slot needs adsense.client too');
  return { client, slot, on: Boolean(client && slot) };
}

// The page CSP. Without ads: only the page's own script and style (by hash), no network.
// With ads: Google's recommended strict CSP for AdSense: the page script is trusted by hash and
// 'strict-dynamic' lets the scripts it loads (adsbygoogle.js and what that loads) run; ads are
// iframes and images from Google's ad servers, which change, so those allow any https: address.
// Ad code sets inline styles, so style-src allows them. object-src, base-uri, form-action stay 'none'.
// analytics (scripts/analytics.mjs): with a token, Cloudflare's beacon may load and report the visit.
export function pageCsp({ script, style, img = "'none'", ads, analytics }) {
  const cf = analytics?.on;
  const off = [
    "default-src 'none'",
    `script-src ${script}${cf ? ` ${BEACON_HOST}` : ''}`,
    `style-src ${style}`,
    `img-src ${img}`,
    cf ? `connect-src ${REPORT_HOST}` : "connect-src 'none'",
    "font-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'"
  ];
  if (!ads?.on) return off.join('; ');
  return [
    "default-src 'none'",
    `script-src ${script} 'strict-dynamic' https:`,
    "style-src 'unsafe-inline'",
    `img-src ${img === "'none'" ? '' : `${img} `}https:`,
    'connect-src https:',
    'frame-src https:',
    "font-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'"
  ].join('; ');
}

// <meta name="google-adsense-account">: lets AdSense check the site belongs to the account.
export const adsMeta = (ads) => (ads.client ? `<meta name="google-adsense-account" content="${ads.client}">` : '');

// /ads.txt: names the one seller allowed to sell ads on the site.
export const adsTxt = (ads) => (ads.client ? `google.com, ${ads.client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n` : null);
