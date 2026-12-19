import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import { defaultHttpTransport, type HttpTransport } from '../utils/httpClient.js';

interface GooglePlacesTextResponse {
  places?: Array<{
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    types?: string[];
  }>;
}

interface GoogleGeocodeResponse {
  status: string;
  results?: Array<{
    place_id: string;
    formatted_address: string;
    types?: string[];
    geometry: {
      location: { lat: number; lng: number };
    };
  }>;
}

interface OpenMeteoFallbackGeocode {
  results?: Array<{
    id: number;
    name: string;
    latitude: number;
    longitude: number;
    country?: string;
    admin1?: string;
    timezone?: string;
  }>;
}

export interface PlaceCandidate {
  placeId: string;
  name: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  types: string[];
  provider: 'google-maps-places' | 'google-maps-geocode' | 'open-meteo-geocoding';
}

export interface MapPreviewResponse {
  provider: 'google-maps' | 'openstreetmap-fallback';
  googleMapsConfigured: boolean;
  fallbackReason: string | null;
  location: {
    label: string;
    formattedAddress: string | null;
    placeId: string | null;
    latitude: number;
    longitude: number;
    zoom: number;
  };
  staticMapProxyPath: string | null;
  leaflet: {
    tileUrlTemplate: string;
    attribution: string;
    center: { latitude: number; longitude: number };
    zoom: number;
  };
  externalLinks: {
    openStreetMapUrl: string;
    googleMapsWebUrl: string;
  };
  retrievedAt: string;
  isCached: boolean;
}

export class GoogleMapsService {
  constructor(
    private readonly transport: HttpTransport = defaultHttpTransport,
    private readonly db: PrismaClient = defaultPrisma,
    private readonly apiKey: string = env.GOOGLE_MAPS_API_KEY,
    private readonly mediaCacheTtlSeconds: number = env.MEDIA_CACHE_TTL_SECONDS
  ) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async searchPlaces(query: string): Promise<{
    places: PlaceCandidate[];
    googleMapsConfigured: boolean;
    note: string | null;
  }> {
    const trimmed = query.trim();
    if (!this.isConfigured()) {
      return {
        places: [],
        googleMapsConfigured: false,
        note: 'GOOGLE_MAPS_API_KEY is not configured; landmark/Places enrichment is disabled (falling back to Open-Meteo Geocoding and OpenStreetMap/Leaflet).',
      };
    }

    const cacheKey = `places:${trimmed.toLowerCase()}`;
    const now = new Date();
    const cached = await this.db.externalMediaCache.findUnique({
      where: { provider_cacheKey: { provider: 'GOOGLE_MAPS', cacheKey } },
    });

    if (cached && cached.expiresAt > now) {
      return {
        places: JSON.parse(cached.payloadJson) as PlaceCandidate[],
        googleMapsConfigured: true,
        note: null,
      };
    }

    try {
      const placesResp = await this.transport.postJson<GooglePlacesTextResponse>(
        env.GOOGLE_MAPS_PLACES_URL,
        { textQuery: trimmed, maxResultCount: 5 },
        {
          headers: {
            'X-Goog-Api-Key': this.apiKey,
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location,places.types',
          },
        }
      );

      const places: PlaceCandidate[] = (placesResp.places ?? [])
        .filter((p) => p.location?.latitude !== undefined && p.location?.longitude !== undefined)
        .map((p) => ({
          placeId: p.id ?? 'unknown',
          name: p.displayName?.text ?? trimmed,
          formattedAddress: p.formattedAddress ?? p.displayName?.text ?? trimmed,
          latitude: p.location!.latitude!,
          longitude: p.location!.longitude!,
          types: p.types ?? [],
          provider: 'google-maps-places',
        }));

      const expiresAt = new Date(now.getTime() + this.mediaCacheTtlSeconds * 1000);
      await this.db.externalMediaCache.upsert({
        where: { provider_cacheKey: { provider: 'GOOGLE_MAPS', cacheKey } },
        create: {
          provider: 'GOOGLE_MAPS',
          cacheKey,
          payloadJson: JSON.stringify(places),
          fetchedAt: now,
          expiresAt,
        },
        update: {
          payloadJson: JSON.stringify(places),
          fetchedAt: now,
          expiresAt,
        },
      });

      return { places, googleMapsConfigured: true, note: null };
    } catch (err) {
      if (cached) {
        return {
          places: JSON.parse(cached.payloadJson) as PlaceCandidate[],
          googleMapsConfigured: true,
          note: 'Serving stale cached Google Places data due to upstream error.',
        };
      }
      return {
        places: [],
        googleMapsConfigured: true,
        note: err instanceof Error ? `Google Places lookup failed: ${err.message}` : 'Google Places lookup failed',
      };
    }
  }

  async getMapPreview(input: {
    latitude?: number;
    longitude?: number;
    location?: string;
    zoom?: number;
  }): Promise<MapPreviewResponse> {
    const zoom = input.zoom ?? 12;
    let lat = input.latitude;
    let lon = input.longitude;
    let label = input.location?.trim() || 'Selected Coordinates';
    let formattedAddress: string | null = null;
    let placeId: string | null = null;
    let isCached = false;
    let retrievedAt = new Date().toISOString();
    let fallbackReason: string | null = null;

    // Resolve coordinates if only location text was provided
    if (lat === undefined || lon === undefined) {
      if (!input.location) {
        throw new AppError('Provide latitude & longitude or location query', 400, 'VALIDATION_ERROR');
      }

      if (this.isConfigured()) {
        const placeSearch = await this.searchPlaces(input.location);
        if (placeSearch.places.length > 0 && placeSearch.places[0]) {
          lat = placeSearch.places[0].latitude;
          lon = placeSearch.places[0].longitude;
          label = placeSearch.places[0].name;
          formattedAddress = placeSearch.places[0].formattedAddress;
          placeId = placeSearch.places[0].placeId;
        }
      }

      if (lat === undefined || lon === undefined) {
        const om = await this.transport.getJson<OpenMeteoFallbackGeocode>(
          env.OPEN_METEO_GEOCODING_URL,
          { params: { name: input.location, count: 1, language: 'en', format: 'json' } }
        );
        const first = om.results?.[0];
        if (!first) {
          throw new AppError(
            `Could not resolve coordinates for "${input.location}"`,
            404,
            'LOCATION_NOT_FOUND'
          );
        }
        lat = first.latitude;
        lon = first.longitude;
        label = [first.name, first.admin1, first.country].filter(Boolean).join(', ');
        formattedAddress = label;
      }
    }

    // Enrich reverse-geocoding metadata if Google Maps API key is configured
    if (this.isConfigured() && !formattedAddress) {
      const cacheKey = `revgeo:${lat.toFixed(4)},${lon.toFixed(4)}`;
      const now = new Date();
      const cached = await this.db.externalMediaCache.findUnique({
        where: { provider_cacheKey: { provider: 'GOOGLE_MAPS', cacheKey } },
      });

      if (cached && cached.expiresAt > now) {
        const parsed = JSON.parse(cached.payloadJson) as {
          formattedAddress: string | null;
          placeId: string | null;
        };
        formattedAddress = parsed.formattedAddress;
        placeId = parsed.placeId;
        isCached = true;
        retrievedAt = cached.fetchedAt.toISOString();
      } else {
        try {
          const geo = await this.transport.getJson<GoogleGeocodeResponse>(
            env.GOOGLE_MAPS_GEOCODING_URL,
            {
              params: {
                latlng: `${lat},${lon}`,
                key: this.apiKey,
              },
            }
          );
          const first = geo.results?.[0];
          if (first) {
            formattedAddress = first.formatted_address;
            placeId = first.place_id;
            if (label === 'Selected Coordinates') {
              label = first.formatted_address;
            }
            const expiresAt = new Date(now.getTime() + this.mediaCacheTtlSeconds * 1000);
            await this.db.externalMediaCache.upsert({
              where: { provider_cacheKey: { provider: 'GOOGLE_MAPS', cacheKey } },
              create: {
                provider: 'GOOGLE_MAPS',
                cacheKey,
                payloadJson: JSON.stringify({ formattedAddress, placeId }),
                fetchedAt: now,
                expiresAt,
              },
              update: {
                payloadJson: JSON.stringify({ formattedAddress, placeId }),
                fetchedAt: now,
                expiresAt,
              },
            });
          }
        } catch (err) {
          fallbackReason =
            err instanceof Error
              ? `Google Maps reverse geocoding unavailable (${err.message}); using OpenStreetMap/Leaflet fallback.`
              : 'Google Maps reverse geocoding unavailable; using OpenStreetMap/Leaflet fallback.';
        }
      }
    } else if (!this.isConfigured()) {
      fallbackReason =
        'GOOGLE_MAPS_API_KEY is not configured; using Open-Meteo Geocoding and OpenStreetMap/Leaflet fallback.';
    }

    const googleConfigured = this.isConfigured() && fallbackReason === null;

    return {
      provider: googleConfigured ? 'google-maps' : 'openstreetmap-fallback',
      googleMapsConfigured: this.isConfigured(),
      fallbackReason,
      location: {
        label,
        formattedAddress,
        placeId,
        latitude: lat,
        longitude: lon,
        zoom,
      },
      staticMapProxyPath: this.isConfigured()
        ? `/api/v1/locations/map-image?latitude=${lat}&longitude=${lon}&zoom=${zoom}`
        : null,
      leaflet: {
        tileUrlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '© OpenStreetMap contributors',
        center: { latitude: lat, longitude: lon },
        zoom,
      },
      externalLinks: {
        openStreetMapUrl: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${zoom}/${lat}/${lon}`,
        googleMapsWebUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`,
      },
      retrievedAt,
      isCached,
    };
  }

  async getStaticMapImage(input: {
    latitude: number;
    longitude: number;
    zoom: number;
  }): Promise<{ data: Buffer; contentType: string }> {
    if (!this.isConfigured()) {
      throw new AppError(
        'Google Static Maps image proxy requires GOOGLE_MAPS_API_KEY on the backend.',
        503,
        'GOOGLE_MAPS_NOT_CONFIGURED'
      );
    }

    return this.transport.getBuffer(env.GOOGLE_MAPS_STATIC_URL, {
      params: {
        center: `${input.latitude},${input.longitude}`,
        zoom: input.zoom,
        size: '640x360',
        markers: `color:red|${input.latitude},${input.longitude}`,
        key: this.apiKey,
      },
    });
  }
}

export const googleMapsService = new GoogleMapsService();
