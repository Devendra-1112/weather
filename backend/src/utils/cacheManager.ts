import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/prisma.js';

export type CacheStatus = 'MISS' | 'HIT' | 'REFRESHED' | 'STALE_FALLBACK';

export interface FreshnessMetadata {
  cacheStatus: CacheStatus;
  isCached: boolean;
  isStale: boolean;
  retrievedAt: string;
  servedAt: string;
  cacheExpiresAt: string;
  observationTime: string | null;
  source: string;
  staleReason?: string;
}

export interface CachedFetchResult<T> {
  data: T;
  freshness: FreshnessMetadata;
}

export interface UpsertLocationInput {
  name: string;
  country?: string | null;
  countryCode?: string | null;
  admin1?: string | null;
  postalCode?: string | null;
  latitude: number;
  longitude: number;
  timezone?: string;
  elevation?: number | null;
  source?: string;
}

export function buildCoordNormalizedKey(latitude: number, longitude: number): string {
  return `coord:${latitude.toFixed(4)},${longitude.toFixed(4)}`;
}

export async function upsertCanonicalLocation(
  input: UpsertLocationInput,
  db: PrismaClient = defaultPrisma
) {
  const normalizedKey = buildCoordNormalizedKey(input.latitude, input.longitude);
  return db.location.upsert({
    where: { normalizedKey },
    create: {
      name: input.name,
      normalizedKey,
      country: input.country ?? null,
      countryCode: input.countryCode ?? null,
      admin1: input.admin1 ?? null,
      postalCode: input.postalCode ?? null,
      latitude: input.latitude,
      longitude: input.longitude,
      timezone: input.timezone ?? 'UTC',
      elevation: input.elevation ?? null,
      source: input.source ?? 'OPEN_METEO',
    },
    update: {
      ...(input.name !== 'Coordinates Lookup' ? { name: input.name } : {}),
      ...(input.country !== undefined ? { country: input.country } : {}),
      ...(input.countryCode !== undefined ? { countryCode: input.countryCode } : {}),
      ...(input.admin1 !== undefined ? { admin1: input.admin1 } : {}),
      ...(input.postalCode !== undefined ? { postalCode: input.postalCode } : {}),
      ...(input.timezone && input.timezone !== 'UTC' ? { timezone: input.timezone } : {}),
      ...(input.elevation !== undefined ? { elevation: input.elevation } : {}),
    },
  });
}

export async function getCachedOrFetch<T>(options: {
  cacheKey: string;
  endpointType: string;
  source: string;
  ttlSeconds: number;
  forceRefresh?: boolean;
  locationId?: string | null;
  extractObservationTime?: (data: T) => string | null;
  fetcher: () => Promise<T>;
  db?: PrismaClient;
  now?: () => Date;
}): Promise<CachedFetchResult<T>> {
  const db = options.db ?? defaultPrisma;
  const nowFn = options.now ?? (() => new Date());
  const now = nowFn();

  const existing = await db.apiCacheEntry.findUnique({
    where: { cacheKey: options.cacheKey },
  });

  if (existing && !options.forceRefresh && existing.expiresAt > now) {
    await db.apiCacheEntry.update({
      where: { id: existing.id },
      data: {
        hitCount: { increment: 1 },
        lastAccessedAt: now,
      },
    });

    const cachedPayload = JSON.parse(existing.payloadJson) as T;
    return {
      data: cachedPayload,
      freshness: {
        cacheStatus: 'HIT',
        isCached: true,
        isStale: false,
        retrievedAt: existing.fetchedAt.toISOString(),
        servedAt: now.toISOString(),
        cacheExpiresAt: existing.expiresAt.toISOString(),
        observationTime: existing.observationTime,
        source: existing.source,
      },
    };
  }

  try {
    const freshData = await options.fetcher();
    const fetchedAt = nowFn();
    const expiresAt = new Date(fetchedAt.getTime() + options.ttlSeconds * 1000);
    const observationTime = options.extractObservationTime
      ? options.extractObservationTime(freshData)
      : null;

    await db.apiCacheEntry.upsert({
      where: { cacheKey: options.cacheKey },
      create: {
        locationId: options.locationId ?? null,
        endpointType: options.endpointType,
        cacheKey: options.cacheKey,
        source: options.source,
        observationTime,
        payloadJson: JSON.stringify(freshData),
        fetchedAt,
        expiresAt,
        lastAccessedAt: fetchedAt,
        hitCount: 0,
      },
      update: {
        locationId: options.locationId ?? existing?.locationId ?? null,
        source: options.source,
        observationTime,
        payloadJson: JSON.stringify(freshData),
        fetchedAt,
        expiresAt,
        lastAccessedAt: fetchedAt,
      },
    });

    return {
      data: freshData,
      freshness: {
        cacheStatus: existing && options.forceRefresh ? 'REFRESHED' : 'MISS',
        isCached: false,
        isStale: false,
        retrievedAt: fetchedAt.toISOString(),
        servedAt: fetchedAt.toISOString(),
        cacheExpiresAt: expiresAt.toISOString(),
        observationTime,
        source: options.source,
      },
    };
  } catch (err) {
    if (existing) {
      const staleData = JSON.parse(existing.payloadJson) as T;
      return {
        data: staleData,
        freshness: {
          cacheStatus: 'STALE_FALLBACK',
          isCached: true,
          isStale: true,
          retrievedAt: existing.fetchedAt.toISOString(),
          servedAt: now.toISOString(),
          cacheExpiresAt: existing.expiresAt.toISOString(),
          observationTime: existing.observationTime,
          source: existing.source,
          staleReason: err instanceof Error ? err.message : 'Upstream API failure',
        },
      };
    }
    throw err;
  }
}
