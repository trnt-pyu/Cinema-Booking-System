// Deliberately validate the known SSR renderer's exact tag format, not arbitrary HTML.
// Only head metadata counts; duplicate/conflicting declarations fail closed.
export function canonicalMetadataChecks(html, expected) {
  const heads = [...html.matchAll(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/gi)];
  const head = heads.length === 1 ? heads[0][1] : '';
  const tags = [...head.matchAll(/<(?:link|meta)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)].map(match => match[0]);
  function attribute(tag, key) {
    const attributes = [...tag.matchAll(/\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)];
    return attributes.filter(match => match[1].toLowerCase() === key).map(match => (match[2] ?? match[3] ?? match[4]).toLowerCase());
  }
  const canonical = tags.filter(tag => /^<link\b/i.test(tag) && attribute(tag, 'rel').some(value => value.split(/\s+/).includes('canonical')));
  const ogUrl = tags.filter(tag => /^<meta\b/i.test(tag) && attribute(tag, 'property').includes('og:url'));
  return {
    canonical: canonical.length === 1 && canonical[0] === '<link rel="canonical" href="' + expected + '">',
    ogUrl: ogUrl.length === 1 && ogUrl[0] === '<meta property="og:url" content="' + expected + '">',
  };
}
