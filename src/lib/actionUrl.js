// Turns a task's stored Action URL into a link that works on the deployed portal.
//
// Action URLs are written by app code and edge functions as root-relative hash
// routes like "/#/happy-cuts" or "/#/workstreams?ws=..." . Used as a raw href on
// GitHub Pages, "/#/..." resolves to thomasshepard.github.io/#/... (the site root,
// missing the /shep-portal/ base path) and lands on GitHub's 404 page. This maps
// any in-app route onto the app's own base path and keeps it in the same tab;
// real external links (https://...) still open in a new tab.
//
// Pure (no imports) so it can be tested with node --test. Pass the app base path
// (import.meta.env.BASE_URL, e.g. "/shep-portal/") as `base`.

export function resolveActionUrl(raw, base = '/') {
  const url = typeof raw === 'string' ? raw.trim() : ''
  if (!url) return null

  const b = base.endsWith('/') ? base : `${base}/`

  // Real external links: keep as is, open in a new tab.
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url) || /^tel:/i.test(url)) {
    return { href: url, external: true }
  }
  // Protocol-relative or any other scheme (javascript:, data:, ...): not safe to link.
  if (url.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(url)) return null

  // In-app routes. The portal uses HashRouter, so every route lives after "#".
  let route = null
  if (url.startsWith(`${b}#`)) route = url.slice(b.length + 1)   // "/shep-portal/#/x"
  else if (url.startsWith('/#')) route = url.slice(2)             // "/#/x"
  else if (url.startsWith('#')) route = url.slice(1)              // "#/x"
  else if (url.startsWith('/')) route = url                       // "/x" (no hash)
  else route = `/${url}`                                          // "tasks/rec1"

  if (!route.startsWith('/')) route = `/${route}`
  return { href: `${b}#${route}`, external: false }
}
