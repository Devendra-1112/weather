import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Check, Edit2, GitCompare, MapPin, Plus, Star, Trash2 } from 'lucide-react';
import { LocationMapCard } from '../components/LocationMapCard';
import { LocationSearchBar } from '../components/LocationSearchBar';
import {
  EmptyStateCard,
  ErrorStateCard,
  SectionHeader,
  SkeletonBlock,
  StatusBadge,
  SurfaceCard,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import { useCurrentWeatherQuery, useSavedLocationsQuery } from '../hooks/useWeatherQueries';
import {
  createSavedLocation,
  deleteSavedLocation,
  updateSavedLocation,
} from '../services/crudApi';
import { getCurrentWeather } from '../services/weatherApi';
import type { SavedLocation, SelectedLocation } from '../types/weather';
import { extractApiError } from '../utils/errors';
import { formatNumber, formatTemperature, formatWindSpeed } from '../utils/formatters';

export function SavedLocationsPage() {
  const {
    selectedLocation,
    selectLocation,
    temperatureUnit,
    windSpeedUnit,
    pushNotification,
  } = useAppContext();
  const queryClient = useQueryClient();

  const [searchFilter, setSearchFilter] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  // Two-city comparison target
  const [compareLoc, setCompareLoc] = useState<SelectedLocation | null>(null);

  const savedQuery = useSavedLocationsQuery({
    search: searchFilter.trim() || undefined,
    isFavorite: favoritesOnly ? true : undefined,
    limit: 50,
  });

  useEffect(() => {
    const sameAsActive =
      compareLoc !== null &&
      Math.abs(compareLoc.latitude - selectedLocation.latitude) < 0.01 &&
      Math.abs(compareLoc.longitude - selectedLocation.longitude) < 0.01;
    if (compareLoc && !sameAsActive) return;
    if (!savedQuery.data) return;
    const distinctSaved = savedQuery.data.items.find(
      (item) =>
        Math.abs(item.latitude - selectedLocation.latitude) >= 0.01 ||
        Math.abs(item.longitude - selectedLocation.longitude) >= 0.01
    );
    if (distinctSaved) {
      setCompareLoc({
        id: distinctSaved.id,
        name: distinctSaved.customLabel || distinctSaved.name,
        country: distinctSaved.country,
        countryCode: distinctSaved.countryCode,
        admin1: distinctSaved.admin1,
        latitude: distinctSaved.latitude,
        longitude: distinctSaved.longitude,
        timezone: distinctSaved.timezone,
        elevation: distinctSaved.elevation,
      });
      return;
    }
    const isLondonActive = selectedLocation.name.toLowerCase().includes('london');
    setCompareLoc(
      isLondonActive
        ? {
            name: 'New Delhi',
            country: 'India',
            countryCode: 'IN',
            admin1: 'Delhi',
            latitude: 28.6139,
            longitude: 77.209,
            timezone: 'Asia/Kolkata',
          }
        : {
            name: 'London',
            country: 'United Kingdom',
            countryCode: 'GB',
            admin1: 'England',
            latitude: 51.5072,
            longitude: -0.1276,
            timezone: 'Europe/London',
          }
    );
  }, [compareLoc, savedQuery.data?.items, selectedLocation]);

  const primaryWeatherQuery = useCurrentWeatherQuery(selectedLocation);
  const compareWeatherQuery = useQuery({
    queryKey: [
      'weather',
      'compareCity',
      compareLoc ? `${compareLoc.latitude.toFixed(4)},${compareLoc.longitude.toFixed(4)}` : 'none',
    ],
    queryFn: () =>
      getCurrentWeather({
        latitude: compareLoc!.latitude,
        longitude: compareLoc!.longitude,
        timezone: compareLoc!.timezone,
        locationName: compareLoc!.name,
      }),
    enabled: Boolean(compareLoc),
    staleTime: 60_000,
  });

  const handleSaveActive = async () => {
    setActionError(null);
    try {
      const saved = await createSavedLocation({
        name: selectedLocation.name,
        country: selectedLocation.country ?? null,
        countryCode: selectedLocation.countryCode ?? null,
        admin1: selectedLocation.admin1 ?? null,
        latitude: selectedLocation.latitude,
        longitude: selectedLocation.longitude,
        timezone: selectedLocation.timezone || 'UTC',
        elevation: selectedLocation.elevation ?? null,
        isSaved: true,
        isFavorite: false,
        upsertIfExists: true,
      });
      selectLocation({ ...selectedLocation, id: saved.id });
      void queryClient.invalidateQueries({ queryKey: ['savedLocations'] });
      pushNotification({
        level: 'success',
        title: 'Location saved',
        message: `${saved.name} added to Saved Locations.`,
      });
    } catch (err) {
      setActionError(extractApiError(err, 'Failed to save location').message);
    }
  };

  const handleToggleFavorite = async (loc: SavedLocation) => {
    setActionError(null);
    try {
      await updateSavedLocation(loc.id, { isFavorite: !loc.isFavorite });
      void queryClient.invalidateQueries({ queryKey: ['savedLocations'] });
    } catch (err) {
      setActionError(extractApiError(err, 'Failed to update favorite').message);
    }
  };

  const handleSaveEdit = async (id: string) => {
    setActionError(null);
    try {
      await updateSavedLocation(id, {
        customLabel: editLabel.trim() || null,
        notes: editNotes.trim() || null,
      });
      setEditingId(null);
      void queryClient.invalidateQueries({ queryKey: ['savedLocations'] });
      pushNotification({
        level: 'success',
        title: 'Location updated',
        message: 'Custom label and notes persisted to SQLite.',
      });
    } catch (err) {
      setActionError(extractApiError(err, 'Update failed').message);
    }
  };

  const handleDelete = async (loc: SavedLocation) => {
    setActionError(null);
    try {
      await deleteSavedLocation(loc.id);
      void queryClient.invalidateQueries({ queryKey: ['savedLocations'] });
      pushNotification({
        level: 'info',
        title: 'Location removed',
        message: `${loc.name} deleted.`,
      });
    } catch (err) {
      setActionError(extractApiError(err, 'Delete failed').message);
    }
  };

  const mapMarkers = useMemo(() => {
    const list: Array<{ label: string; latitude: number; longitude: number; subtitle?: string; accent?: 'primary' | 'secondary' }> = [];
    if (compareLoc) {
      list.push({
        label: `Compare: ${compareLoc.name}`,
        latitude: compareLoc.latitude,
        longitude: compareLoc.longitude,
        subtitle: compareLoc.country ?? compareLoc.timezone,
        accent: 'secondary',
      });
    }
    return list;
  }, [compareLoc]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <StatusBadge tone="sky">SQLite Persistent Locations & Side-by-Side Map Comparison</StatusBadge>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            Saved Locations & City Comparison
          </h1>
          <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
            Manage saved regions, toggle favorites, switch active dashboard context, or compare two cities side-by-side on Leaflet/OpenStreetMap.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSaveActive()}
          className="cc-focus-ring inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
        >
          <Plus className="h-3.5 w-3.5" /> Save "{selectedLocation.name}"
        </button>
      </div>

      {actionError && <ErrorStateCard title="Location action error" message={actionError} />}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Saved Locations List */}
        <SurfaceCard className="lg:col-span-7">
          <SectionHeader
            title="Saved Locations"
            icon={<Bookmark className="h-4 w-4 text-sky-400" />}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Filter saved..."
                  aria-label="Filter saved locations"
                  className="rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setFavoritesOnly((prev) => !prev)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-medium ${
                    favoritesOnly
                      ? 'bg-amber-400 text-slate-950'
                      : 'border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] text-[var(--cc-text-secondary)]'
                  }`}
                >
                  Favorites
                </button>
              </div>
            }
          />

          {savedQuery.isLoading ? (
            <SkeletonBlock className="h-52" />
          ) : savedQuery.error ? (
            <ErrorStateCard
              title="Unable to load saved locations"
              message={extractApiError(savedQuery.error).message}
              onRetry={() => void savedQuery.refetch()}
            />
          ) : !savedQuery.data?.items.length ? (
            <EmptyStateCard
              title="No saved locations yet"
              description="Search any city or save your active location to manage bookmarks, custom notes, and quick switching."
              icon={<MapPin className="h-8 w-8" />}
            />
          ) : (
            <ul className="space-y-2.5">
              {savedQuery.data.items.map((loc) => (
                <li
                  key={loc.id}
                  className="cc-muted-surface rounded-xl p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            selectLocation({
                              id: loc.id,
                              name: loc.customLabel || loc.name,
                              country: loc.country,
                              countryCode: loc.countryCode,
                              admin1: loc.admin1,
                              latitude: loc.latitude,
                              longitude: loc.longitude,
                              timezone: loc.timezone,
                              elevation: loc.elevation,
                            })
                          }
                          className="text-left text-sm font-semibold text-sky-400 hover:underline"
                        >
                          {loc.customLabel || loc.name}
                        </button>
                        {loc.customLabel && (
                          <span className="text-[11px] text-[var(--cc-text-muted)]">({loc.name})</span>
                        )}
                      </div>
                      <p className="font-mono-num mt-0.5 text-[11px] text-[var(--cc-text-muted)]">
                        {loc.country ? `${loc.country} • ` : ''}
                        {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)} • TZ {loc.timezone}
                      </p>
                      {loc.notes && <p className="mt-1 text-[11px] text-[var(--cc-text-secondary)]">{loc.notes}</p>}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCompareLoc({
                            id: loc.id,
                            name: loc.customLabel || loc.name,
                            country: loc.country,
                            latitude: loc.latitude,
                            longitude: loc.longitude,
                            timezone: loc.timezone,
                          })
                        }
                        className="rounded-lg border border-[var(--cc-border)] px-2 py-1 text-[11px] hover:border-indigo-400"
                      >
                        Compare
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleFavorite(loc)}
                        aria-label={`Toggle favorite for ${loc.name}`}
                        className="rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-amber-400"
                      >
                        <Star className={`h-3.5 w-3.5 ${loc.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(loc.id);
                          setEditLabel(loc.customLabel ?? '');
                          setEditNotes(loc.notes ?? '');
                        }}
                        aria-label={`Edit ${loc.name}`}
                        className="rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-sky-400"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(loc)}
                        aria-label={`Delete ${loc.name}`}
                        className="rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {editingId === loc.id && (
                    <div className="mt-3 grid gap-2 border-t border-[var(--cc-border)] pt-3 sm:grid-cols-3">
                      <input
                        type="text"
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        placeholder="Custom label"
                        className="rounded-lg border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface)] px-2.5 py-1 text-xs"
                      />
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Notes..."
                        className="rounded-lg border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface)] px-2.5 py-1 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(loc.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 text-xs font-semibold text-slate-950"
                        >
                          <Check className="h-3 w-3" /> Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-[var(--cc-border)] px-2.5 py-1 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SurfaceCard>

        {/* Interactive Map & Live Comparison */}
        <div className="space-y-4 lg:col-span-5">
          <LocationMapCard
            location={selectedLocation}
            extraMarkers={mapMarkers}
            heightClass="h-64"
            title="Interactive Region Map (Leaflet + OSM)"
          />

          <SurfaceCard>
            <SectionHeader
              title="Live City Comparison"
              subtitle={`Compare ${selectedLocation.name} against another city`}
              icon={<GitCompare className="h-4 w-4 text-indigo-400" />}
            />
            <div className="mb-3">
              <LocationSearchBar
                compact
                placeholder="Pick second city to compare..."
                onSelectCandidate={(loc) => setCompareLoc(loc)}
              />
            </div>

            {compareLoc ? (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="cc-muted-surface rounded-xl p-3">
                  <p className="font-semibold text-sky-400">{selectedLocation.name}</p>
                  {primaryWeatherQuery.data ? (
                    <div className="mt-1.5 space-y-1 font-mono-num">
                      <p className="text-lg font-bold">
                        {formatTemperature(primaryWeatherQuery.data.current.temperatureC, temperatureUnit)}
                      </p>
                      <p className="font-sans text-[11px] text-[var(--cc-text-muted)]">
                        {primaryWeatherQuery.data.current.weatherDescription}
                      </p>
                      <p>Humidity: {formatNumber(primaryWeatherQuery.data.current.relativeHumidityPct, 0, '%')}</p>
                      <p>Wind: {formatWindSpeed(primaryWeatherQuery.data.current.windSpeedKph, windSpeedUnit)}</p>
                    </div>
                  ) : (
                    <SkeletonBlock className="mt-2 h-16" />
                  )}
                </div>

                <div className="cc-muted-surface rounded-xl p-3">
                  <p className="font-semibold text-indigo-400">{compareLoc.name}</p>
                  {compareWeatherQuery.isLoading ? (
                    <SkeletonBlock className="mt-2 h-16" />
                  ) : compareWeatherQuery.data ? (
                    <div className="mt-1.5 space-y-1 font-mono-num">
                      <p className="text-lg font-bold">
                        {formatTemperature(compareWeatherQuery.data.current.temperatureC, temperatureUnit)}
                      </p>
                      <p className="font-sans text-[11px] text-[var(--cc-text-muted)]">
                        {compareWeatherQuery.data.current.weatherDescription}
                      </p>
                      <p>Humidity: {formatNumber(compareWeatherQuery.data.current.relativeHumidityPct, 0, '%')}</p>
                      <p>Wind: {formatWindSpeed(compareWeatherQuery.data.current.windSpeedKph, windSpeedUnit)}</p>
                    </div>
                  ) : (
                    <p className="mt-2 text-rose-400">Comparison failed</p>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--cc-text-muted)]">
                Select &ldquo;Compare&rdquo; on any saved location above or search a second city to compare live weather and markers.
              </p>
            )}
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
}
