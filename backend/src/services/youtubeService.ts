import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import { defaultHttpTransport, type HttpTransport } from '../utils/httpClient.js';

interface YouTubeSearchApiResponse {
  items?: Array<{
    id?: { kind?: string; videoId?: string };
    snippet?: {
      publishedAt?: string;
      channelId?: string;
      title?: string;
      description?: string;
      channelTitle?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
}

export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  channelTitle: string;
  description: string;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  watchUrl: string;
  embedUrl: string;
}

export interface YouTubeSearchResponse {
  available: boolean;
  status: 'ok' | 'unavailable_missing_key' | 'quota_exceeded' | 'upstream_error';
  message: string | null;
  location: string;
  videos: YouTubeVideoItem[];
  freshness: {
    cacheStatus: 'HIT' | 'MISS' | 'REFRESHED' | 'STALE_FALLBACK' | 'NOT_APPLICABLE';
    isCached: boolean;
    isStale: boolean;
    retrievedAt: string;
    cacheExpiresAt: string | null;
    source: string;
  };
}

export class YouTubeService {
  constructor(
    private readonly transport: HttpTransport = defaultHttpTransport,
    private readonly db: PrismaClient = defaultPrisma,
    private readonly apiKey: string = env.YOUTUBE_API_KEY,
    private readonly mediaCacheTtlSeconds: number = env.MEDIA_CACHE_TTL_SECONDS
  ) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async searchLocationVideos(input: {
    location: string;
    maxResults?: number;
    refresh?: boolean;
  }): Promise<YouTubeSearchResponse> {
    const location = input.location.trim();
    const maxResults = input.maxResults ?? 5;
    const cacheKey = `youtube:${location.toLowerCase()}:max=${maxResults}`;
    const now = new Date();

    const existingCache = await this.db.externalMediaCache.findUnique({
      where: { provider_cacheKey: { provider: 'YOUTUBE', cacheKey } },
    });

    if (existingCache && !input.refresh && existingCache.expiresAt > now) {
      const cachedVideos = JSON.parse(existingCache.payloadJson) as YouTubeVideoItem[];
      return {
        available: true,
        status: 'ok',
        message: null,
        location,
        videos: cachedVideos,
        freshness: {
          cacheStatus: 'HIT',
          isCached: true,
          isStale: false,
          retrievedAt: existingCache.fetchedAt.toISOString(),
          cacheExpiresAt: existingCache.expiresAt.toISOString(),
          source: 'youtube-data-api-v3',
        },
      };
    }

    if (!this.isConfigured()) {
      return {
        available: false,
        status: 'unavailable_missing_key',
        message:
          'YOUTUBE_API_KEY is not configured on the backend; YouTube location video retrieval is disabled.',
        location,
        videos: [],
        freshness: {
          cacheStatus: 'NOT_APPLICABLE',
          isCached: false,
          isStale: false,
          retrievedAt: now.toISOString(),
          cacheExpiresAt: null,
          source: 'youtube-data-api-v3',
        },
      };
    }

    try {
      const raw = await this.transport.getJson<YouTubeSearchApiResponse>(env.YOUTUBE_SEARCH_URL, {
        params: {
          part: 'snippet',
          q: `${location} weather travel guide`,
          type: 'video',
          videoEmbeddable: 'true',
          safeSearch: 'strict',
          maxResults,
          key: this.apiKey,
        },
      });

      const videos: YouTubeVideoItem[] = [];
      for (const item of raw.items ?? []) {
        const videoId = item.id?.videoId;
        const snippet = item.snippet;
        if (!videoId || !snippet?.title) continue;

        const thumbnailUrl =
          snippet.thumbnails?.high?.url ??
          snippet.thumbnails?.medium?.url ??
          snippet.thumbnails?.default?.url ??
          null;

        videos.push({
          videoId,
          title: snippet.title,
          channelTitle: snippet.channelTitle ?? 'Unknown Channel',
          description: snippet.description ?? '',
          publishedAt: snippet.publishedAt ?? null,
          thumbnailUrl,
          watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
          embedUrl: `https://www.youtube.com/embed/${videoId}`,
        });
      }

      const matchingLocation = await this.db.location.findFirst({
        where: { name: location },
        select: { id: true },
      });

      const fetchedAt = new Date();
      const expiresAt = new Date(fetchedAt.getTime() + this.mediaCacheTtlSeconds * 1000);

      await this.db.externalMediaCache.upsert({
        where: { provider_cacheKey: { provider: 'YOUTUBE', cacheKey } },
        create: {
          locationId: matchingLocation?.id ?? null,
          provider: 'YOUTUBE',
          cacheKey,
          payloadJson: JSON.stringify(videos),
          fetchedAt,
          expiresAt,
        },
        update: {
          locationId: matchingLocation?.id ?? existingCache?.locationId ?? null,
          payloadJson: JSON.stringify(videos),
          fetchedAt,
          expiresAt,
        },
      });

      return {
        available: true,
        status: 'ok',
        message: null,
        location,
        videos,
        freshness: {
          cacheStatus: existingCache && input.refresh ? 'REFRESHED' : 'MISS',
          isCached: false,
          isStale: false,
          retrievedAt: fetchedAt.toISOString(),
          cacheExpiresAt: expiresAt.toISOString(),
          source: 'youtube-data-api-v3',
        },
      };
    } catch (err) {
      if (existingCache) {
        const staleVideos = JSON.parse(existingCache.payloadJson) as YouTubeVideoItem[];
        return {
          available: true,
          status: 'ok',
          message:
            err instanceof Error
              ? `Serving stale cached videos because YouTube API failed (${err.message})`
              : 'Serving stale cached videos because YouTube API failed.',
          location,
          videos: staleVideos,
          freshness: {
            cacheStatus: 'STALE_FALLBACK',
            isCached: true,
            isStale: true,
            retrievedAt: existingCache.fetchedAt.toISOString(),
            cacheExpiresAt: existingCache.expiresAt.toISOString(),
            source: 'youtube-data-api-v3',
          },
        };
      }

      const isQuotaOrRate =
        err instanceof AppError &&
        (err.statusCode === 429 ||
          err.code === 'UPSTREAM_RATE_LIMITED' ||
          (typeof (err.details as { upstreamStatus?: number })?.upstreamStatus === 'number' &&
            (err.details as { upstreamStatus?: number }).upstreamStatus === 403));

      return {
        available: false,
        status: isQuotaOrRate ? 'quota_exceeded' : 'upstream_error',
        message:
          isQuotaOrRate
            ? 'YouTube Data API quota or rate limit exceeded. Please try again later.'
            : err instanceof Error
              ? `YouTube lookup failed: ${err.message}`
              : 'YouTube lookup failed',
        location,
        videos: [],
        freshness: {
          cacheStatus: 'NOT_APPLICABLE',
          isCached: false,
          isStale: false,
          retrievedAt: now.toISOString(),
          cacheExpiresAt: null,
          source: 'youtube-data-api-v3',
        },
      };
    }
  }
}

export const youtubeService = new YouTubeService();
