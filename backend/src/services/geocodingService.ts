import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { type FreshnessMetadata, getCachedOrFetch } from '../utils/cacheManager.js';
import { defaultHttpTransport, type HttpTransport } from '../utils/httpClient.js';
import { googleMapsService, type GoogleMapsService } from './googleMapsService.js';

interface OpenMeteoGeocodingRaw {
  results?: Array<{
    id: number;
    name: string;
    latitude: number;
    longitude: number;
    elevation?: number;
    feature_code?: string;
    country_code?: string;
    country?: string;
    admin1?: string;
    admin2?: string;
    timezone?: string;
    population?: number;
    postcodes?: string[];
  }>;
}

export interface GeocodedLocationCandidate {
  externalId: string;
  name: string;
  displayName: string;
  country: string | null;
  countryCode: string | null;
  admin1: string | null;
  admin2: string | null;
  latitude: number;
  longitude: number;
  timezone: string;
  elevation: number | null;
  population: number | null;
  postcodes: string[];
  source: 'open-meteo-geocoding' | 'coordinates-input' | 'google-maps-places';
}

export interface LocationSearchResponse {
  query: string;
  count: number;
  ambiguous: boolean;
  requiresDisambiguation: boolean;
  disambiguationMessage: string | null;
  results: GeocodedLocationCandidate[];
  landmarkFallback: {
    attempted: boolean;
    googleMapsConfigured: boolean;
    note: string | null;
  };
  freshness: FreshnessMetadata;
}

const COORDINATE_PAIR_RE = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;

export function parseCoordinateQuery(
  query: string
): { latitude: number; longitude: number } | null {
  const match = COORDINATE_PAIR_RE.exec(query);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { latitude: lat, longitude: lon };
}

export class GeocodingService {
  constructor(
    private readonly transport: HttpTransport = defaultHttpTransport,
    private readonly db: PrismaClient = defaultPrisma,
    private readonly mapsService: GoogleMapsService = googleMapsService,
    private readonly cacheTtlSeconds: number = env.WEATHER_CACHE_TTL_SECONDS
  ) {}

  async searchLocations(input: {
    q: string;
    count?: number;
    includeLandmarks?: boolean;
  }): Promise<LocationSearchResponse> {
    const query = input.q.trim();
    const count = input.count ?? 10;
    const includeLandmarks = Boolean(input.includeLandmarks);

    // Handle direct "latitude, longitude" search queries cleanly
    const parsedCoords = parseCoordinateQuery(query);
    if (parsedCoords) {
      const nowIso = new Date().toISOString();
      return {
        query,
        count: 1,
        ambiguous: false,
        requiresDisambiguation: false,
        disambiguationMessage: null,
        results: [
          {
            externalId: `coord:${parsedCoords.latitude.toFixed(4)},${parsedCoords.longitude.toFixed(4)}`,
            name: `Coordinates (${parsedCoords.latitude.toFixed(4)}, ${parsedCoords.longitude.toFixed(4)})`,
            displayName: `${parsedCoords.latitude.toFixed(4)}, ${parsedCoords.longitude.toFixed(4)}`,
            country: null,
            countryCode: null,
            admin1: null,
            admin2: null,
            latitude: parsedCoords.latitude,
            longitude: parsedCoords.longitude,
            timezone: 'auto',
            elevation: null,
            population: null,
            postcodes: [],
            source: 'coordinates-input',
          },
        ],
        landmarkFallback: {
          attempted: false,
          googleMapsConfigured: this.mapsService.isConfigured(),
          note: null,
        },
        freshness: {
          cacheStatus: 'MISS',
          isCached: false,
          isStale: false,
          retrievedAt: nowIso,
          servedAt: nowIso,
          cacheExpiresAt: nowIso,
          observationTime: null,
          source: 'coordinates-parser',
        },
      };
    }

    const normalizedKey = `geocode:${query.toLowerCase()}:c=${count}:lm=${includeLandmarks ? 1 : 0}`;
    const cached = await getCachedOrFetch<Omit<LocationSearchResponse, 'freshness'>>({
      cacheKey: normalizedKey,
      endpointType: 'GEOCODING',
      source: 'open-meteo-geocoding',
      ttlSeconds: this.cacheTtlSeconds,
      db: this.db,
      fetcher: async () => {
        const raw = await this.transport.getJson<OpenMeteoGeocodingRaw>(
          env.OPEN_METEO_GEOCODING_URL,
          {
            params: {
              name: query,
              count,
              language: 'en',
              format: 'json',
            },
          }
        );

        const results: GeocodedLocationCandidate[] = (raw.results ?? []).map((item) => {
          const parts = [item.name, item.admin1, item.country].filter(Boolean);
          return {
            externalId: `open-meteo:${item.id}`,
            name: item.name,
            displayName: parts.join(', '),
            country: item.country ?? null,
            countryCode: item.country_code ?? null,
            admin1: item.admin1 ?? null,
            admin2: item.admin2 ?? null,
            latitude: item.latitude,
            longitude: item.longitude,
            timezone: item.timezone ?? 'UTC',
            elevation: item.elevation ?? null,
            population: item.population ?? null,
            postcodes: item.postcodes ?? [],
            source: 'open-meteo-geocoding',
          };
        });

        let attemptedLandmark = false;
        let landmarkNote: string | null = null;

        if (results.length === 0 || includeLandmarks) {
          attemptedLandmark = true;
          const places = await this.mapsService.searchPlaces(query);
          if (places.places.length > 0) {
            for (const p of places.places) {
              results.push({
                externalId: `gmaps:${p.placeId}`,
                name: p.name,
                displayName: p.formattedAddress,
                country: null,
                countryCode: null,
                admin1: null,
                admin2: null,
                latitude: p.latitude,
                longitude: p.longitude,
                timezone: 'auto',
                elevation: null,
                population: null,
                postcodes: [],
                source: 'google-maps-places',
              });
            }
          } else if (places.note) {
            landmarkNote = places.note;
          }
        }

        const ambiguous = results.length > 1;
        return {
          query,
          count: results.length,
          ambiguous,
          requiresDisambiguation: ambiguous,
          disambiguationMessage: ambiguous
            ? `Found ${results.length} matching locations for "${query}". Please select a specific candidate explicitly.`
            : results.length === 0
              ? `No matching locations found for "${query}".`
              : null,
          results,
          landmarkFallback: {
            attempted: attemptedLandmark,
            googleMapsConfigured: this.mapsService.isConfigured(),
            note: landmarkNote,
          },
        };
      },
    });

    return {
      ...cached.data,
      freshness: cached.freshness,
    };
  }
}

export const geocodingService = new GeocodingService();
