import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ExternalLink, Map as MapIcon } from 'lucide-react';
import { useMapPreviewQuery } from '../hooks/useWeatherQueries';
import type { SelectedLocation } from '../types/weather';
import { extractApiError } from '../utils/errors';
import { ErrorStateCard, SectionHeader, SkeletonBlock, StatusBadge, SurfaceCard } from './ui/Primitives';

export interface MapMarkerPoint {
  label: string;
  latitude: number;
  longitude: number;
  subtitle?: string;
  accent?: 'primary' | 'secondary';
}

export function LocationMapCard({
  location,
  extraMarkers = [],
  heightClass = 'h-64',
  title = 'Location Map',
}: {
  location: SelectedLocation;
  extraMarkers?: MapMarkerPoint[];
  heightClass?: string;
  title?: string;
}) {
  const { data, isLoading, error, refetch } = useMapPreviewQuery(location);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || !data) return;

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = L.map(container, {
        center: [data.leaflet.center.latitude, data.leaflet.center.longitude],
        zoom: data.leaflet.zoom || 11,
        zoomControl: true,
        attributionControl: true,
      });
    } else {
      mapInstanceRef.current.setView(
        [data.leaflet.center.latitude, data.leaflet.center.longitude],
        data.leaflet.zoom || 11
      );
    }

    const map = mapInstanceRef.current;
    map.eachLayer((layer) => {
      map.removeLayer(layer);
    });

    L.tileLayer(data.leaflet.tileUrlTemplate, {
      attribution: data.leaflet.attribution,
      maxZoom: 18,
    }).addTo(map);

    const points: MapMarkerPoint[] = [
      {
        label: location.name,
        latitude: data.location.latitude,
        longitude: data.location.longitude,
        subtitle: data.location.formattedAddress || `${location.timezone}`,
        accent: 'primary',
      },
      ...extraMarkers,
    ];

    const bounds: L.LatLngExpression[] = [];
    points.forEach((pt) => {
      bounds.push([pt.latitude, pt.longitude]);
      const color = pt.accent === 'secondary' ? '#818cf8' : '#38bdf8';
      const marker = L.circleMarker([pt.latitude, pt.longitude], {
        radius: pt.accent === 'secondary' ? 7 : 9,
        color: '#0f172a',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      }).addTo(map);

      marker.bindPopup(
        `<div style="font-family:Inter,sans-serif;font-size:12px;"><strong>${pt.label}</strong><br/>${pt.latitude.toFixed(4)}, ${pt.longitude.toFixed(4)}${pt.subtitle ? `<br/><span>${pt.subtitle}</span>` : ''}</div>`
      );
    });

    if (extraMarkers.length > 0 && bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [32, 32], maxZoom: 11 });
    }
  }, [data, extraMarkers, location.name, location.timezone]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  const parsedErr = error ? extractApiError(error) : null;

  return (
    <SurfaceCard>
      <SectionHeader
        title={title}
        subtitle={
          data
            ? `${data.location.label} • ${data.location.latitude.toFixed(4)}, ${data.location.longitude.toFixed(4)}`
            : `${location.name} • ${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`
        }
        icon={<MapIcon className="h-4 w-4 text-sky-400" />}
        action={
          data && (
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge tone={data.googleMapsConfigured ? 'emerald' : 'sky'}>
                {data.provider}
              </StatusBadge>
              <a
                href={data.externalLinks.openStreetMapUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] px-2 py-1 text-[11px] text-[var(--cc-text-secondary)] hover:border-sky-400"
              >
                OSM <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )
        }
      />

      {isLoading && <SkeletonBlock className={heightClass} />}
      {!isLoading && parsedErr && (
        <ErrorStateCard
          title="Map preview unavailable"
          message={parsedErr.message}
          code={parsedErr.code}
          onRetry={() => void refetch()}
        />
      )}

      {!isLoading && data && (
        <>
          <div ref={mapContainerRef} className={`${heightClass} w-full overflow-hidden rounded-xl border border-[var(--cc-border)]`} />
          {data.fallbackReason && (
            <p className="mt-2.5 text-[11px] text-[var(--cc-text-muted)]">
              Interactive Leaflet/OpenStreetMap active ({data.fallbackReason}).
            </p>
          )}
        </>
      )}
    </SurfaceCard>
  );
}
