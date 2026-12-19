import { useRef, useState, type FormEvent } from 'react';
import { AlertCircle, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { searchLocations } from '../services/weatherApi';
import type { GeocodedLocationCandidate, LocationSearchResponse, SelectedLocation } from '../types/weather';
import { extractApiError } from '../utils/errors';

function formatGeolocationError(geoErr: GeolocationPositionError): {
  title: string;
  detail: string;
} {
  if (geoErr.code === 1) {
    return {
      title: `Location permission denied (${geoErr.message || 'User denied Geolocation'})`,
      detail:
        'Allow Location access in your browser site settings (lock/tune icon next to localhost:5173) and make sure Windows Settings -> Privacy & security -> Location is enabled — or search any city, ZIP code, or "lat, lon" instead.',
    };
  }
  if (geoErr.code === 2) {
    return {
      title: 'Device location unavailable',
      detail: `${geoErr.message || 'Position could not be determined.'} Search any city, postal code, or coordinates instead.`,
    };
  }
  if (geoErr.code === 3) {
    return {
      title: 'Geolocation request timed out',
      detail: 'Retry or search any city, postal code, or "lat, lon" directly.',
    };
  }
  return {
    title: 'Geolocation unavailable',
    detail: geoErr.message || 'Search manually using city name, ZIP code, or coordinates.',
  };
}

export function LocationSearchBar({
  onSelectCandidate,
  placeholder = 'Search city, ZIP (10001), or lat, lon...',
  compact = false,
}: {
  onSelectCandidate?: (loc: SelectedLocation) => void;
  placeholder?: string;
  compact?: boolean;
}) {
  const { selectLocation, pushNotification } = useAppContext();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searchResult, setSearchResult] = useState<LocationSearchResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [geoFailed, setGeoFailed] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const clearErrorState = () => {
    setErrorMsg(null);
    setErrorDetail(null);
    setGeoFailed(false);
  };

  const commitLocation = (candidate: GeocodedLocationCandidate) => {
    const next: SelectedLocation = {
      name: candidate.name,
      country: candidate.country,
      countryCode: candidate.countryCode,
      admin1: candidate.admin1,
      latitude: candidate.latitude,
      longitude: candidate.longitude,
      timezone: candidate.timezone || 'auto',
      elevation: candidate.elevation,
    };
    if (onSelectCandidate) {
      onSelectCandidate(next);
    } else {
      selectLocation(next);
    }
    setDropdownOpen(false);
    clearErrorState();
    pushNotification({
      level: 'info',
      title: 'Location switched',
      message: `Now viewing ${candidate.displayName} (${candidate.latitude.toFixed(2)}, ${candidate.longitude.toFixed(2)})`,
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setErrorMsg('Enter at least 2 characters (city name, postal code, or "lat, lon").');
      setErrorDetail(null);
      setGeoFailed(false);
      setDropdownOpen(true);
      return;
    }
    setLoading(true);
    clearErrorState();
    setDropdownOpen(true);
    try {
      const res = await searchLocations(trimmed, { count: 10, includeLandmarks: true });
      setSearchResult(res);
      const firstCandidate = res.results[0];
      if (!res.requiresDisambiguation && res.results.length === 1 && firstCandidate) {
        commitLocation(firstCandidate);
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Location search failed');
      setErrorMsg(`${parsed.code}: ${parsed.message}`);
      setSearchResult(null);
    } finally {
      setLoading(false);
    }
  };

  const handleUseBrowserGeolocation = () => {
    if (!navigator.geolocation) {
      setErrorMsg('Browser geolocation is unavailable in this environment.');
      setErrorDetail('Search any city, postal code, or "lat, lon" coordinates manually instead.');
      setGeoFailed(true);
      setDropdownOpen(true);
      return;
    }
    setLocating(true);
    clearErrorState();
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        const chosen: SelectedLocation = {
          name: `My Location (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
          latitude: lat,
          longitude: lon,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'auto',
        };
        if (onSelectCandidate) {
          onSelectCandidate(chosen);
        } else {
          selectLocation(chosen);
        }
        setQuery(`${lat}, ${lon}`);
        setDropdownOpen(false);
        setLocating(false);
        pushNotification({
          level: 'success',
          title: 'Browser location applied',
          message: `Coordinates set to ${lat}, ${lon}`,
        });
      },
      (geoErr) => {
        const formatted = formatGeolocationError(geoErr);
        setLocating(false);
        setErrorMsg(formatted.title);
        setErrorDetail(formatted.detail);
        setGeoFailed(true);
        setDropdownOpen(true);
        pushNotification({
          level: 'warning',
          title: formatted.title,
          message: formatted.detail,
        });
      },
      { timeout: 8000 }
    );
  };

  return (
    <div className="relative w-full">
      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--cc-text-muted)]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label="Search locations"
            className={`cc-focus-ring w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] pl-9 pr-8 text-sm text-[var(--cc-text-primary)] placeholder:text-[var(--cc-text-muted)] ${
              compact ? 'py-1.5 text-xs' : 'py-2'
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSearchResult(null);
                clearErrorState();
                setDropdownOpen(false);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={loading}
          className={`cc-focus-ring shrink-0 rounded-xl bg-sky-500 px-3.5 font-medium text-slate-950 transition hover:bg-sky-400 disabled:opacity-60 ${
            compact ? 'py-1.5 text-xs' : 'py-2 text-xs'
          }`}
        >
          {loading ? 'Searching...' : 'Search'}
        </button>

        <button
          type="button"
          onClick={handleUseBrowserGeolocation}
          disabled={locating}
          title="Use my browser geolocation"
          aria-label="Use current browser geolocation"
          className={`cc-focus-ring shrink-0 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-2.5 text-[var(--cc-text-secondary)] transition hover:border-sky-400 hover:text-[var(--cc-text-primary)] disabled:opacity-50 ${
            compact ? 'py-1.5' : 'py-2'
          }`}
        >
          <LocateFixed className={`h-4 w-4 ${locating ? 'animate-pulse text-sky-400' : ''}`} />
        </button>
      </form>

      {dropdownOpen && (errorMsg || searchResult) && (
        <div
          role="region"
          aria-label="Location search results"
          className="cc-glass absolute left-0 right-0 top-full z-50 mt-2 max-h-96 overflow-y-auto rounded-2xl p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--cc-border)] pb-2 text-[11px] text-[var(--cc-text-muted)]">
            <span>
              {searchResult
                ? `${searchResult.count} match${searchResult.count === 1 ? '' : 'es'} for "${searchResult.query}"`
                : 'Search status'}
            </span>
            <button
              type="button"
              onClick={() => setDropdownOpen(false)}
              className="text-sky-400 hover:underline"
            >
              Close
            </button>
          </div>

          {errorMsg && (
            <div className="space-y-2 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <p className="font-semibold">{errorMsg}</p>
                  {errorDetail && <p className="text-[11px] opacity-90">{errorDetail}</p>}
                </div>
              </div>
              {geoFailed && (
                <div className="flex flex-wrap gap-2 pl-6 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearErrorState();
                      setDropdownOpen(false);
                      inputRef.current?.focus();
                    }}
                    className="cc-focus-ring rounded-lg border border-current/25 px-2.5 py-1 text-[11px] font-medium hover:bg-rose-500/10"
                  >
                    Search a city instead
                  </button>
                  <button
                    type="button"
                    onClick={handleUseBrowserGeolocation}
                    className="cc-focus-ring rounded-lg border border-current/25 px-2.5 py-1 text-[11px] font-medium hover:bg-rose-500/10"
                  >
                    Retry geolocation
                  </button>
                </div>
              )}
            </div>
          )}

          {searchResult && searchResult.requiresDisambiguation && (
            <div className="mb-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-300">
              <strong>Multiple matching locations found:</strong>{' '}
              {searchResult.disambiguationMessage || 'Please choose the exact city/region below.'}
            </div>
          )}

          {searchResult && searchResult.landmarkFallback.note && (
            <p className="mb-2 text-[11px] text-[var(--cc-text-muted)]">
              {searchResult.landmarkFallback.note}
            </p>
          )}

          {searchResult && searchResult.results.length === 0 && (
            <p className="py-3 text-center text-xs text-[var(--cc-text-muted)]">
              No locations found. Try adding country name, US/EU postal code, or exact lat, lon coordinates.
            </p>
          )}

          {searchResult && searchResult.results.length > 0 && (
            <ul className="space-y-1">
              {searchResult.results.map((cand) => (
                <li key={cand.externalId}>
                  <button
                    type="button"
                    onClick={() => commitLocation(cand)}
                    className="cc-focus-ring flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-sky-500/10"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--cc-text-primary)]">
                          {cand.displayName}
                        </p>
                        <p className="font-mono-num text-[11px] text-[var(--cc-text-muted)]">
                          {cand.latitude.toFixed(4)}, {cand.longitude.toFixed(4)} • TZ: {cand.timezone}
                          {cand.elevation !== null ? ` • ${Math.round(cand.elevation)}m` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md border border-[var(--cc-border)] px-1.5 py-0.5 text-[10px] text-[var(--cc-text-muted)]">
                      {cand.source}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
