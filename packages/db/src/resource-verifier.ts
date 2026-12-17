/**
 * Runtime-independent educational resource URL & canonical identifier verifier.
 * Enforces Section 4 rules:
 * - Never permits YouTube search-result URLs (/results?search_query=...) in verified active library.
 * - Derives immutable identity keys (yt:pl:<ID>, yt:vid:<ID>, ext:<slug>).
 * - Separates verified live entries cleanly from manual_unverified and unverified_ai_suggestion leads.
 */

export interface ResourceUrlValidationResult {
  valid_for_active_library: boolean;
  normalized_resource_id: string | null;
  playlist_id: string | null;
  video_id: string | null;
  is_search_url: boolean;
  error: string | null;
}

const YOUTUBE_PLAYLIST_RE = /^[A-Za-z0-9_-]{10,64}$/;
const YOUTUBE_VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;

export function verifyCanonicalResourceUrl(rawUrl: string): ResourceUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid_for_active_library: false, normalized_resource_id: null, playlist_id: null, video_id: null, is_search_url: false, error: 'Empty resource URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid_for_active_library: false, normalized_resource_id: null, playlist_id: null, video_id: null, is_search_url: false, error: 'Malformed URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid_for_active_library: false, normalized_resource_id: null, playlist_id: null, video_id: null, is_search_url: false, error: 'Resource URL must use HTTPS.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isYtHost = host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be';

  if (isYtHost) {
    if (parsed.pathname.includes('/results') || parsed.searchParams.has('search_query')) {
      return {
        valid_for_active_library: false,
        normalized_resource_id: null,
        playlist_id: null,
        video_id: null,
        is_search_url: true,
        error: 'YouTube search-result URLs are prohibited in the permanent verified catalog.',
      };
    }

    const listId = parsed.searchParams.get('list');
    if (listId) {
      if (!YOUTUBE_PLAYLIST_RE.test(listId)) {
        return { valid_for_active_library: false, normalized_resource_id: null, playlist_id: null, video_id: null, is_search_url: false, error: 'Malformed YouTube playlist ID.' };
      }
      return {
        valid_for_active_library: true,
        normalized_resource_id: `yt:pl:${listId}`,
        playlist_id: listId,
        video_id: parsed.searchParams.get('v'),
        is_search_url: false,
        error: null,
      };
    }

    const vidId = host === 'youtu.be' ? parsed.pathname.slice(1).split('/')[0] ?? null : parsed.searchParams.get('v');
    if (vidId && YOUTUBE_VIDEO_RE.test(vidId)) {
      return {
        valid_for_active_library: true,
        normalized_resource_id: `yt:vid:${vidId}`,
        playlist_id: null,
        video_id: vidId,
        is_search_url: false,
        error: null,
      };
    }

    return {
      valid_for_active_library: false,
      normalized_resource_id: null,
      playlist_id: null,
      video_id: null,
      is_search_url: false,
      error: 'YouTube URL lacks canonical playlist list=... or video v=... identifier.',
    };
  }

  const slug = `${host}${parsed.pathname}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
  return {
    valid_for_active_library: true,
    normalized_resource_id: `ext:${slug}`,
    playlist_id: null,
    video_id: null,
    is_search_url: false,
    error: null,
  };
}
