import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Moon, Save, Settings as SettingsIcon, Sun } from 'lucide-react';
import {
  ErrorStateCard,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import { useSavedLocationsQuery } from '../hooks/useWeatherQueries';
import { extractApiError } from '../utils/errors';
import type { PrecipitationUnit, TemperatureUnit, WindSpeedUnit } from '../utils/formatters';

export function SettingsPage() {
  const {
    theme,
    setTheme,
    preferences,
    uiPreferences,
    updateUiPreferences,
    saveBackendPreferences,
    savingPreferences,
    pushNotification,
  } = useAppContext();

  const savedQuery = useSavedLocationsQuery({ limit: 100 });

  const [tempUnit, setTempUnit] = useState<TemperatureUnit>(preferences.temperatureUnit);
  const [windUnit, setWindUnit] = useState<WindSpeedUnit>(preferences.windSpeedUnit);
  const [precipUnit, setPrecipUnit] = useState<PrecipitationUnit>(preferences.precipitationUnit);
  const [refreshMinutes, setRefreshMinutes] = useState<number>(
    Math.max(1, Math.round((preferences.autoRefreshIntervalMs || 900_000) / 60_000))
  );
  const [defaultLocationId, setDefaultLocationId] = useState<string>(preferences.defaultLocationId ?? '');
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    setTempUnit(preferences.temperatureUnit);
    setWindUnit(preferences.windSpeedUnit);
    setPrecipUnit(preferences.precipitationUnit);
    setRefreshMinutes(Math.max(1, Math.round((preferences.autoRefreshIntervalMs || 900_000) / 60_000)));
    setDefaultLocationId(preferences.defaultLocationId ?? '');
  }, [preferences]);

  const handleSaveBackendPrefs = async (e: FormEvent) => {
    e.preventDefault();
    setSaveErr(null);
    setSaveSuccess(false);
    try {
      await saveBackendPreferences({
        temperatureUnit: tempUnit,
        windSpeedUnit: windUnit,
        precipitationUnit: precipUnit,
        autoRefreshIntervalMs: refreshMinutes * 60_000,
        defaultLocationId: defaultLocationId || null,
      });
      setSaveSuccess(true);
      pushNotification({
        level: 'success',
        title: 'Preferences saved',
        message: 'Units, default location, and auto-refresh interval persisted to SQLite.',
      });
    } catch (err) {
      setSaveErr(extractApiError(err, 'Failed to persist preferences').message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <StatusBadge tone="indigo">Backend-Persisted Preferences</StatusBadge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Platform Settings & Experience
        </h1>
        <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
          Configure measurement units, default city, refresh schedule, and theme preferences. ClimateCast AI runs locally without user account authentication.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Theme & Display Settings */}
        <SurfaceCard className="lg:col-span-5">
          <SectionHeader
            title="Appearance & Data Display"
            subtitle="Saved automatically in browser storage"
            icon={<SettingsIcon className="h-4 w-4 text-sky-400" />}
          />

          <div className="space-y-5 text-xs">
            <div>
              <p className="mb-2 font-medium text-[var(--cc-text-secondary)]">Color Theme</p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`cc-focus-ring flex items-center justify-center gap-2 rounded-xl border p-3 font-medium ${
                    theme === 'dark'
                      ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)]'
                  }`}
                >
                  <Moon className="h-4 w-4" /> Dark (Default)
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`cc-focus-ring flex items-center justify-center gap-2 rounded-xl border p-3 font-medium ${
                    theme === 'light'
                      ? 'border-sky-500 bg-sky-500/15 text-sky-600'
                      : 'border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)]'
                  }`}
                >
                  <Sun className="h-4 w-4" /> Light Mode
                </button>
              </div>
            </div>

            <div className="space-y-3 border-t border-[var(--cc-border)] pt-4">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span>Show ML 90% residual confidence intervals</span>
                <input
                  type="checkbox"
                  checked={uiPreferences.showConfidenceIntervals}
                  onChange={(e) =>
                    updateUiPreferences({ showConfidenceIntervals: e.target.checked })
                  }
                  className="h-4 w-4 accent-sky-500"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span>Show interactive Leaflet map on Overview</span>
                <input
                  type="checkbox"
                  checked={uiPreferences.showOverviewMap}
                  onChange={(e) =>
                    updateUiPreferences({ showOverviewMap: e.target.checked })
                  }
                  className="h-4 w-4 accent-sky-500"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span>Use compact Overview chart height</span>
                <input
                  type="checkbox"
                  checked={uiPreferences.compactCharts}
                  onChange={(e) =>
                    updateUiPreferences({ compactCharts: e.target.checked })
                  }
                  className="h-4 w-4 accent-sky-500"
                />
              </label>
            </div>
          </div>
        </SurfaceCard>

        {/* Backend SQLite Preferences Form */}
        <SurfaceCard className="lg:col-span-7">
          <SectionHeader
            title="Units, Refresh Cadence & Default Location"
            subtitle="Synchronized directly with Express & SQLite AppPreference"
          />

          <form onSubmit={handleSaveBackendPrefs} className="space-y-4 text-xs">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pref-temp" className="block font-medium text-[var(--cc-text-secondary)]">
                  Temperature Unit
                </label>
                <select
                  id="pref-temp"
                  value={tempUnit}
                  onChange={(e) => setTempUnit(e.target.value as TemperatureUnit)}
                  className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2"
                >
                  <option value="celsius">Celsius (°C)</option>
                  <option value="fahrenheit">Fahrenheit (°F)</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-wind" className="block font-medium text-[var(--cc-text-secondary)]">
                  Wind Speed Unit
                </label>
                <select
                  id="pref-wind"
                  value={windUnit}
                  onChange={(e) => setWindUnit(e.target.value as WindSpeedUnit)}
                  className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2"
                >
                  <option value="kmh">km/h</option>
                  <option value="mph">mph</option>
                  <option value="ms">m/s</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-precip" className="block font-medium text-[var(--cc-text-secondary)]">
                  Precipitation Unit
                </label>
                <select
                  id="pref-precip"
                  value={precipUnit}
                  onChange={(e) => setPrecipUnit(e.target.value as PrecipitationUnit)}
                  className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2"
                >
                  <option value="mm">Millimeters (mm)</option>
                  <option value="inch">Inches (in)</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-refresh" className="block font-medium text-[var(--cc-text-secondary)]">
                  Auto-Refresh Interval
                </label>
                <select
                  id="pref-refresh"
                  value={refreshMinutes}
                  onChange={(e) => setRefreshMinutes(Number(e.target.value))}
                  className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2"
                >
                  <option value={5}>Every 5 minutes</option>
                  <option value={15}>Every 15 minutes (Default)</option>
                  <option value={30}>Every 30 minutes</option>
                  <option value={60}>Every 60 minutes</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="pref-loc" className="block font-medium text-[var(--cc-text-secondary)]">
                Default Saved Location
              </label>
              <select
                id="pref-loc"
                value={defaultLocationId}
                onChange={(e) => setDefaultLocationId(e.target.value)}
                className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2"
              >
                <option value="">None (use last selected)</option>
                {savedQuery.data?.items.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.customLabel || loc.name} ({loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)})
                  </option>
                ))}
              </select>
            </div>

            {saveErr && <ErrorStateCard title="Preference save failed" message={saveErr} />}
            {saveSuccess && (
              <p className="flex items-center gap-1.5 text-emerald-400">
                <CheckCircle2 className="h-4 w-4" /> Settings saved successfully.
              </p>
            )}

            <button
              type="submit"
              disabled={savingPreferences}
              className="cc-focus-ring inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {savingPreferences ? 'Saving...' : 'Save Preferences to Backend'}
            </button>
          </form>
        </SurfaceCard>
      </div>
    </div>
  );
}
