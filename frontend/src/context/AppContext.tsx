import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { frontendEnv } from '../config/env';
import {
  getPreferences,
  listSavedLocations,
  updatePreferences,
} from '../services/crudApi';
import type { AppPreference, SelectedLocation } from '../types/weather';
import type {
  PrecipitationUnit,
  TemperatureUnit,
  WindSpeedUnit,
} from '../utils/formatters';

export type ThemeMode = 'dark' | 'light';

export interface UiDisplayPreferences {
  showConfidenceIntervals: boolean;
  showOverviewMap: boolean;
  compactCharts: boolean;
}

export interface NotificationItem {
  id: string;
  level: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
  timestamp: string;
}

const DEFAULT_LOCATION: SelectedLocation = {
  name: 'New Delhi',
  country: 'India',
  countryCode: 'IN',
  admin1: 'Delhi',
  latitude: 28.6139,
  longitude: 77.209,
  timezone: 'Asia/Kolkata',
};

const THEME_STORAGE_KEY = 'climatecast.theme';
const LOCATION_STORAGE_KEY = 'climatecast.selectedLocation';
const UI_PREFS_STORAGE_KEY = 'climatecast.uiPrefs';

const DEFAULT_UI_PREFS: UiDisplayPreferences = {
  showConfidenceIntervals: true,
  showOverviewMap: true,
  compactCharts: false,
};

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return stored === 'light' ? 'light' : 'dark';
}

function readInitialLocation(): SelectedLocation {
  if (typeof window === 'undefined') return DEFAULT_LOCATION;
  try {
    const raw = window.localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return DEFAULT_LOCATION;
    const parsed = JSON.parse(raw) as SelectedLocation;
    if (
      parsed &&
      typeof parsed.name === 'string' &&
      typeof parsed.latitude === 'number' &&
      typeof parsed.longitude === 'number'
    ) {
      return parsed;
    }
  } catch {
    // ignore malformed localStorage
  }
  return DEFAULT_LOCATION;
}

function readInitialUiPrefs(): UiDisplayPreferences {
  if (typeof window === 'undefined') return DEFAULT_UI_PREFS;
  try {
    const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_UI_PREFS;
    return { ...DEFAULT_UI_PREFS, ...(JSON.parse(raw) as Partial<UiDisplayPreferences>) };
  } catch {
    return DEFAULT_UI_PREFS;
  }
}

interface AppContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;
  selectedLocation: SelectedLocation;
  selectLocation: (loc: SelectedLocation) => void;
  preferences: AppPreference;
  temperatureUnit: TemperatureUnit;
  windSpeedUnit: WindSpeedUnit;
  precipitationUnit: PrecipitationUnit;
  autoRefreshIntervalMs: number;
  uiPreferences: UiDisplayPreferences;
  updateUiPreferences: (patch: Partial<UiDisplayPreferences>) => void;
  saveBackendPreferences: (patch: {
    temperatureUnit?: TemperatureUnit;
    windSpeedUnit?: WindSpeedUnit;
    precipitationUnit?: PrecipitationUnit;
    autoRefreshIntervalMs?: number;
    defaultLocationId?: string | null;
  }) => Promise<AppPreference>;
  savingPreferences: boolean;
  notifications: NotificationItem[];
  pushNotification: (item: Omit<NotificationItem, 'id' | 'timestamp'>) => void;
  clearNotifications: () => void;
  refreshActiveData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [selectedLocation, setSelectedLocation] = useState<SelectedLocation>(readInitialLocation);
  const [hasExplicitSelection, setHasExplicitSelection] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.localStorage.getItem(LOCATION_STORAGE_KEY));
  });
  const [uiPreferences, setUiPreferences] = useState<UiDisplayPreferences>(readInitialUiPrefs);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const prefsQuery = useQuery({
    queryKey: ['preferences'],
    queryFn: getPreferences,
    staleTime: 60_000,
    retry: 1,
  });

  const savedLocationsQuery = useQuery({
    queryKey: ['savedLocations', 'boot'],
    queryFn: () => listSavedLocations({ limit: 50, isSaved: true }),
    staleTime: 60_000,
    retry: 1,
  });

  // Apply explicit backend defaultLocationId on first load if user has not picked a city
  useEffect(() => {
    if (hasExplicitSelection) return;
    const defId = prefsQuery.data?.defaultLocationId;
    const items = savedLocationsQuery.data?.items;
    if (!defId || !items?.length) return;
    const matched = items.find((item) => item.id === defId);
    if (matched) {
      setSelectedLocation({
        id: matched.id,
        name: matched.customLabel || matched.name,
        country: matched.country,
        countryCode: matched.countryCode,
        admin1: matched.admin1,
        latitude: matched.latitude,
        longitude: matched.longitude,
        timezone: matched.timezone,
        elevation: matched.elevation,
      });
    }
  }, [hasExplicitSelection, prefsQuery.data?.defaultLocationId, savedLocationsQuery.data?.items]);

  const updatePrefMutation = useMutation({
    mutationFn: updatePreferences,
    onSuccess: (updated) => {
      queryClient.setQueryData(['preferences'], updated);
    },
  });

  const selectLocation = useCallback((loc: SelectedLocation) => {
    setHasExplicitSelection(true);
    setSelectedLocation(loc);
    window.localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc));
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const updateUiPreferences = useCallback((patch: Partial<UiDisplayPreferences>) => {
    setUiPreferences((prev) => {
      const next = { ...prev, ...patch };
      window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const pushNotification = useCallback((item: Omit<NotificationItem, 'id' | 'timestamp'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setNotifications((prev) => [
      { ...item, id, timestamp: new Date().toISOString() },
      ...prev.slice(0, 14),
    ]);
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const refreshActiveData = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['weather'] });
    void queryClient.invalidateQueries({ queryKey: ['airQuality'] });
    void queryClient.invalidateQueries({ queryKey: ['systemHealth'] });
    void queryClient.invalidateQueries({ queryKey: ['ml'] });
  }, [queryClient]);

  const fallbackPrefs: AppPreference = useMemo(
    () => ({
      id: 'default',
      temperatureUnit: 'celsius',
      windSpeedUnit: 'kmh',
      precipitationUnit: 'mm',
      autoRefreshIntervalMs: frontendEnv.weatherRefreshIntervalMs,
      defaultLocationId: null,
      updatedAt: new Date(0).toISOString(),
    }),
    []
  );

  const preferences = prefsQuery.data ?? fallbackPrefs;

  const value: AppContextValue = {
    theme,
    toggleTheme,
    setTheme,
    selectedLocation,
    selectLocation,
    preferences,
    temperatureUnit: preferences.temperatureUnit,
    windSpeedUnit: preferences.windSpeedUnit,
    precipitationUnit: preferences.precipitationUnit,
    autoRefreshIntervalMs: preferences.autoRefreshIntervalMs || frontendEnv.weatherRefreshIntervalMs,
    uiPreferences,
    updateUiPreferences,
    saveBackendPreferences: updatePrefMutation.mutateAsync,
    savingPreferences: updatePrefMutation.isPending,
    notifications,
    pushNotification,
    clearNotifications,
    refreshActiveData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside AppProvider');
  }
  return ctx;
}
