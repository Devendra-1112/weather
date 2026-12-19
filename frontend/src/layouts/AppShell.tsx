import { useEffect, useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bookmark,
  Bot,
  CalendarDays,
  Clock,
  CloudSun,
  Cpu,
  Download,
  History,
  LayoutDashboard,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  Star,
  Sun,
  Wind,
  X,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useSavedLocationsQuery, useSystemHealthQuery } from '../hooks/useWeatherQueries';
import { createSavedLocation } from '../services/crudApi';
import { LocationSearchBar } from '../components/LocationSearchBar';
import { extractApiError } from '../utils/errors';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/live-weather', label: 'Live Weather', icon: CloudSun },
  { to: '/forecast', label: '5-Day Forecast', icon: CalendarDays },
  { to: '/historical', label: 'Historical Weather', icon: History },
  { to: '/ml-forecast', label: 'ML Forecasting', icon: Cpu },
  { to: '/air-quality', label: 'Air Quality', icon: Wind },
  { to: '/anomalies', label: 'Anomaly Detection', icon: AlertTriangle },
  { to: '/analytics', label: 'Climate Analytics', icon: BarChart3 },
  { to: '/assistant', label: 'AI Assistant', icon: Bot },
  { to: '/locations', label: 'Saved Locations', icon: Bookmark },
  { to: '/exports', label: 'Export Center', icon: Download },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const {
    theme,
    toggleTheme,
    selectedLocation,
    selectLocation,
    notifications,
    clearNotifications,
    refreshActiveData,
    pushNotification,
    autoRefreshIntervalMs,
  } = useAppContext();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [savingLoc, setSavingLoc] = useState(false);
  const [nowTick, setNowTick] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const healthQuery = useSystemHealthQuery();
  const savedQuery = useSavedLocationsQuery({ limit: 50 });

  const weatherApiReady = Boolean(
    healthQuery.data?.services.backend.integrations?.weatherApiConfigured
  );
  const formattedLocalTime = (() => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        timeZone: selectedLocation.timezone || 'UTC',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }).format(nowTick);
    } catch {
      return nowTick.toLocaleTimeString();
    }
  })();
  const refreshMinutes = Math.max(1, Math.round(autoRefreshIntervalMs / 60_000));

  const matchedSaved = savedQuery.data?.items.find(
    (item) =>
      Math.abs(item.latitude - selectedLocation.latitude) < 0.01 &&
      Math.abs(item.longitude - selectedLocation.longitude) < 0.01
  );

  const handleSaveCurrentLocation = async () => {
    setSavingLoc(true);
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
        isFavorite: true,
        upsertIfExists: true,
      });
      selectLocation({
        ...selectedLocation,
        id: saved.id,
      });
      void savedQuery.refetch();
      pushNotification({
        level: 'success',
        title: 'Location saved',
        message: `${saved.name} saved to your locations.`,
      });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to save location');
      pushNotification({
        level: 'error',
        title: 'Save failed',
        message: parsed.message,
      });
    } finally {
      setSavingLoc(false);
    }
  };

  const backendHealthy = healthQuery.data?.services.backend.status === 'healthy';
  const mlHealthy = healthQuery.data?.services.mlService.status === 'healthy';
  const geminiMode = healthQuery.data?.services.mlService.ai?.active_mode ?? 'unknown';

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Primary navigation" className="flex-1 space-y-1 px-3 py-4">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          onClick={onNavigate}
          className={({ isActive }) =>
            `cc-focus-ring flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
              isActive
                ? 'bg-sky-500/15 text-sky-400 ring-1 ring-inset ring-sky-500/30'
                : 'text-[var(--cc-text-secondary)] hover:bg-[var(--cc-bg-surface-muted)] hover:text-[var(--cc-text-primary)]'
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[var(--cc-bg-canvas)] text-[var(--cc-text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--cc-border)] bg-[var(--cc-bg-surface)] lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-[var(--cc-border)] px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 text-slate-950 shadow-sm">
            <CloudSun className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-[var(--cc-text-primary)]">
              ClimateCast AI
            </p>
            <p className="truncate text-[10px] font-medium uppercase tracking-wider text-[var(--cc-text-muted)]">
              Weather Intelligence
            </p>
          </div>
        </div>

        {renderNavLinks()}

        <div className="border-t border-[var(--cc-border)] p-4 text-xs">
          <div className="rounded-xl bg-[var(--cc-bg-surface-muted)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--cc-text-secondary)]">Platform Health</span>
              <Activity
                className={`h-3.5 w-3.5 ${backendHealthy ? 'text-emerald-400' : 'text-amber-400'}`}
                aria-hidden="true"
              />
            </div>
            <p className="mt-1.5 text-[11px] text-[var(--cc-text-muted)]">
              API: <span className={backendHealthy ? 'text-emerald-400' : 'text-amber-400'}>{backendHealthy ? 'Online' : 'Checking'}</span> • ML:{' '}
              <span className={mlHealthy ? 'text-sky-400' : 'text-amber-400'}>{mlHealthy ? 'Ready' : 'Offline'}</span>
            </p>
            <p className="mt-0.5 truncate text-[10px] text-[var(--cc-text-muted)]">
              AI Mode: {geminiMode}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] text-[var(--cc-text-muted)]">
              <span>Feeds: Open-Meteo</span>
              <span>•</span>
              <span className={weatherApiReady ? 'text-emerald-400' : 'text-[var(--cc-text-muted)]'}>
                {weatherApiReady ? 'WeatherAPI Live' : 'WeatherAPI Off'}
              </span>
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[var(--cc-bg-surface)] shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-[var(--cc-border)] px-5">
              <div className="flex items-center gap-2">
                <CloudSun className="h-5 w-5 text-sky-400" />
                <span className="font-bold">ClimateCast AI</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="cc-focus-ring rounded-lg p-1.5 text-[var(--cc-text-muted)] hover:text-[var(--cc-text-primary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderNavLinks(() => setMobileNavOpen(false))}</div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[var(--cc-border)] bg-[var(--cc-bg-glass)] backdrop-blur-md">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="cc-focus-ring rounded-xl border border-[var(--cc-border-strong)] p-2 text-[var(--cc-text-secondary)] lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5">
                <span className="max-w-[150px] truncate text-xs font-semibold sm:max-w-[220px]">
                  {selectedLocation.name}
                  {selectedLocation.country ? `, ${selectedLocation.country}` : ''}
                </span>
                <span className="font-mono-num hidden text-[11px] text-[var(--cc-text-muted)] sm:inline">
                  {selectedLocation.latitude.toFixed(2)}, {selectedLocation.longitude.toFixed(2)}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSaveCurrentLocation()}
                  disabled={savingLoc}
                  title={matchedSaved ? 'Already in Saved Locations' : 'Save & Favorite location'}
                  aria-label="Save current location"
                  className="cc-focus-ring rounded p-0.5 text-[var(--cc-text-muted)] transition hover:text-amber-400"
                >
                  <Star
                    className={`h-3.5 w-3.5 ${matchedSaved ? 'fill-amber-400 text-amber-400' : ''}`}
                  />
                </button>
              </div>
            </div>

            <div className="order-3 w-full md:order-2 md:max-w-md md:flex-1">
              <LocationSearchBar compact />
            </div>

            <div className="order-2 flex items-center gap-2 md:order-3">
              <div
                className="hidden items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium lg:flex"
                title={`Real-time local station clock (${selectedLocation.timezone}) • Auto-refresh every ${refreshMinutes}m`}
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
                <span className="font-semibold text-emerald-500">LIVE</span>
                <span className="text-[var(--cc-text-muted)]">•</span>
                <Clock className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                <span className="font-mono-num text-[var(--cc-text-primary)]" data-testid="shell-live-clock">
                  {formattedLocalTime}
                </span>
                <span className="hidden text-[10px] text-[var(--cc-text-muted)] xl:inline">
                  ({refreshMinutes}m sync)
                </span>
              </div>
              <button
                type="button"
                onClick={refreshActiveData}
                title="Refresh weather and ML queries"
                aria-label="Refresh weather and ML data"
                className="cc-focus-ring inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--cc-text-secondary)] transition hover:border-sky-400 hover:text-[var(--cc-text-primary)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-label="Toggle system status and notifications"
                  className="cc-focus-ring relative rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] p-2 text-[var(--cc-text-secondary)] transition hover:border-sky-400 hover:text-[var(--cc-text-primary)]"
                >
                  <Bell className="h-4 w-4" />
                  {notifications.length > 0 && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-sky-400" />
                  )}
                </button>

                {notifOpen && (
                  <div
                    role="region"
                    aria-label="Notifications and service status"
                    className="cc-glass absolute right-0 top-full z-50 mt-2 w-80 max-w-[90vw] rounded-2xl p-3 shadow-2xl"
                  >
                    <div className="mb-2 flex items-center justify-between border-b border-[var(--cc-border)] pb-2">
                      <span className="text-xs font-semibold">System Status & Activity</span>
                      {notifications.length > 0 && (
                        <button
                          type="button"
                          onClick={clearNotifications}
                          className="text-[11px] text-sky-400 hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="mb-2 rounded-xl bg-[var(--cc-bg-surface-muted)] p-2.5 text-[11px] text-[var(--cc-text-secondary)]">
                      <p>
                        Backend DB:{' '}
                        <strong>{healthQuery.data?.services.backend.database ?? 'unknown'}</strong>
                      </p>
                      <p>
                        ML Models:{' '}
                        <strong>{healthQuery.data?.services.mlService.ml?.models_loaded?.length ?? 0} loaded</strong>
                      </p>
                      <p>AI Mode: {geminiMode}</p>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="py-2 text-center text-xs text-[var(--cc-text-muted)]">
                        No recent alerts.
                      </p>
                    ) : (
                      <ul className="max-h-56 space-y-1.5 overflow-y-auto">
                        {notifications.map((n) => (
                          <li
                            key={n.id}
                            className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)]/70 p-2 text-xs"
                          >
                            <p className="font-semibold text-[var(--cc-text-primary)]">{n.title}</p>
                            <p className="text-[11px] text-[var(--cc-text-muted)]">{n.message}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                className="cc-focus-ring rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] p-2 text-[var(--cc-text-secondary)] transition hover:border-sky-400 hover:text-[var(--cc-text-primary)]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4 text-indigo-500" />}
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
