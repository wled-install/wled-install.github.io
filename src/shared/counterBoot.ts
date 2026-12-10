/**
 * Visitor counter for pages that forward right away (G-23): the FAQ entry page "/", legacy FAQ
 * URLs, Install's oldmethod.html. Their target sees this site as referrer and does not count, so the
 * forwarding page counts the visit itself, with the same rules as countVisit() in counter.ts: not in
 * automated browsers, only on a fresh navigation from outside the site, after prerendering. The flag
 * on window (not stored anywhere) keeps countVisit() from counting the same page load again.
 *
 * No imports and only erasable TypeScript, so Node scripts (e.g. FAQ scripts/flatten-html.mjs) can
 * import this file directly. Put the script only into production builds, never into previews.
 */
export const COUNTER_URL = 'https://wled-api.myhome-control.de/counter-api/counter.php';
export const COUNTER_FLAG = '__wledVisitCounted';

export const COUNTER_BOOT_SCRIPT =
  `(function(){try{if(navigator.webdriver||window.${COUNTER_FLAG})return;window.${COUNTER_FLAG}=1;` +
  `var n=performance.getEntriesByType&&performance.getEntriesByType('navigation')[0];if(n&&n.type!=='navigate'&&n.type!=='prerender')return;` +
  `var r=document.referrer;if(r){try{if(new URL(r).host===location.host)return}catch(e){}}` +
  `var s=function(){fetch('${COUNTER_URL}',{method:'GET',mode:'no-cors',keepalive:true}).catch(function(){})};` +
  `if(document.prerendering)document.addEventListener('prerenderingchange',s,{once:true});else s()}catch(e){}})()`;

/** `<script>` tag for a forwarding page; empty in previews (base path other than "/", G-39) */
export const counterBootTag = (base: string): string => (base === '/' ? `<script>${COUNTER_BOOT_SCRIPT}</script>` : '');
