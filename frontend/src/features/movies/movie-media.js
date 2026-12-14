const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

// Curated Blender Foundation / Blender Studio CC-BY open movie showcase IDs used as B-12 demo media.
// Kept distinct from official film trailers in UI labels and descriptions.
const DEMO_SHOWCASE_YOUTUBE_IDS = new Set([
  'PVGeM40dABA',
  'WhWc3b3KhnY',
  'R6MlUcmOul8',
  'YE7VzlLtp-4',
  'UXqq0ZvbOnk',
  'eRsGyueVLvQ',
  'mN0zPOpADL4',
  'Y-rmzh0PI3c',
  'u9lj-c29dxI',
  'lqiN98z6Dak',
  'Z4C82eyhwgU',
  '_cMxraX_5RE',
  'aqz-KE-bpKQ',
  'SkVqJ1SGeL0',
  'pKmSdY56VtY',
]);

export function extractYouTubeVideoId(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  let videoId = null;
  if (host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
    if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v');
    } else if (parsed.pathname.startsWith('/embed/')) {
      videoId = parsed.pathname.slice('/embed/'.length).split('/')[0];
    }
  } else if (host === 'youtu.be') {
    videoId = parsed.pathname.slice(1).split('/')[0];
  }
  if (!videoId || !YOUTUBE_ID_PATTERN.test(videoId) || /^demo_/i.test(videoId)) return null;
  return videoId;
}

export function extractYouTubeEmbedUrl(rawUrl) {
  const videoId = extractYouTubeVideoId(rawUrl);
  return videoId ? `https://www.youtube-nocookie.com/embed/${videoId}` : null;
}

export function isDemoShowcaseVideo(rawUrl) {
  const videoId = extractYouTubeVideoId(rawUrl);
  return Boolean(videoId && DEMO_SHOWCASE_YOUTUBE_IDS.has(videoId));
}
