import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { AppShell } from './layouts/AppShell';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { AirQualityPage } from './pages/AirQualityPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AnomalyDetectionPage } from './pages/AnomalyDetectionPage';
import { ExportCenterPage } from './pages/ExportCenterPage';
import { ForecastPage } from './pages/ForecastPage';
import { HistoricalWeatherPage } from './pages/HistoricalWeatherPage';
import { LiveWeatherPage } from './pages/LiveWeatherPage';
import { MlForecastPage } from './pages/MlForecastPage';
import { OverviewDashboardPage } from './pages/OverviewDashboardPage';
import { SavedLocationsPage } from './pages/SavedLocationsPage';
import { SettingsPage } from './pages/SettingsPage';

export function createAppQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
      },
    },
  });
}

const defaultQueryClient = createAppQueryClient();

export function AppRoutes() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<OverviewDashboardPage />} />
        <Route path="/live-weather" element={<LiveWeatherPage />} />
        <Route path="/forecast" element={<ForecastPage />} />
        <Route path="/historical" element={<HistoricalWeatherPage />} />
        <Route path="/ml-forecast" element={<MlForecastPage />} />
        <Route path="/air-quality" element={<AirQualityPage />} />
        <Route path="/anomalies" element={<AnomalyDetectionPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/assistant" element={<AiAssistantPage />} />
        <Route path="/locations" element={<SavedLocationsPage />} />
        <Route path="/exports" element={<ExportCenterPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export function App({ queryClient = defaultQueryClient }: { queryClient?: QueryClient }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AppProvider>
    </QueryClientProvider>
  );
}

export default App;
