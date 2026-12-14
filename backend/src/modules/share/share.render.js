const entities = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;',
  '\u2028': '&#8232;', '\u2029': '&#8233;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"'`\u2028\u2029]/g, character => entities[character]);
}

export function truncateDescription(value) {
  const text = (value ?? '').trim().replace(/\s+/gu, ' ');
  const characters = Array.from(text);
  if (characters.length <= 200) return text;
  return characters.slice(0, 199).join('').trimEnd() + '…';
}

function httpsUrl(value) {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

function shareOrigin(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value ? url.origin : null;
  } catch {
    return null;
  }
}

function document(title, metadata, body) {
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${metadata}
<style>
body { font-family: system-ui, sans-serif; line-height: 1.5; margin: 2rem auto; max-width: 45rem; padding: 0 1rem; overflow-wrap: anywhere; }
img { max-width: 100%; width: 18rem; height: auto; }
dt { font-weight: bold; }
dd { margin: 0 0 .5rem; }
</style>
</head>
<body><main>
${body}
</main></body>
</html>`;
}

const statusLabels = new Map([
  ['now_showing', 'Đang chiếu'],
  ['coming_soon', 'Sắp chiếu'],
  ['ended', 'Đã ngừng chiếu'],
]);

export function renderMovieSharePage(movie, { origin } = {}) {
  const title = escapeHtml(movie.title);
  const description = escapeHtml(truncateDescription(movie.description));
  const id = encodeURIComponent(movie.id);
  const trustedOrigin = shareOrigin(origin);
  const localArt = /^\/posters\/(?:[a-z0-9-]+\.(?:jpg|png|svg)|s08-modern\/(?:M0[1-5]|C26-(?:0[6-9]|1[0-9]|2[0-4]))\.(?:jpe?g|png))$/.test(movie.posterUrl);
  const poster = localArt && trustedOrigin
    ? trustedOrigin + movie.posterUrl
    : httpsUrl(movie.posterUrl);
  const canonical = trustedOrigin && escapeHtml(`${trustedOrigin}/share/movies/${id}`);
  const metadata = [
    description && `<meta name="description" content="${description}">`,
    '<meta property="og:type" content="video.movie">',
    `<meta property="og:title" content="${title}">`,
    description && `<meta property="og:description" content="${description}">`,
    poster && `<meta property="og:image" content="${escapeHtml(poster)}">`,
    canonical && `<meta property="og:url" content="${canonical}">`,
    '<meta property="og:locale" content="vi_VN">',
    '<meta property="og:site_name" content="CineNova">',
    `<meta name="twitter:card" content="${poster ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${title}">`,
    description && `<meta name="twitter:description" content="${description}">`,
    poster && `<meta name="twitter:image" content="${escapeHtml(poster)}">`,
    canonical && `<link rel="canonical" href="${canonical}">`,
  ].filter(Boolean).join('\n');

  const facts = [
    ['Thể loại', movie.genre],
    ['Đạo diễn', movie.director],
    ['Thời lượng', movie.durationMinutes && `${movie.durationMinutes} phút`],
    ['Ngày công chiếu', movie.releaseDate],
    ['Phân loại', movie.rating],
    ['Định dạng', movie.format],
    ['Ngôn ngữ', movie.language],
    ['Trạng thái', statusLabels.get(movie.status)],
  ].filter(([, value]) => value).map(([label, value]) =>
    `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`
  ).join('\n');

  return document(title, metadata, `<h1>${title}</h1>
${poster ? `<img src="${escapeHtml(poster)}" alt="Áp phích phim ${title}">` : ''}
${description ? `<p>${description}</p>` : ''}
<dl>
${facts}
</dl>
<a href="/movies/${escapeHtml(id)}">Xem phim và đặt vé</a>`);
}

export function renderShareErrorPage(message) {
  const text = escapeHtml(message);
  return document(text, '', `<h1>${text}</h1>`);
}
