import { useState, type FormEvent } from 'react';
import { CheckCircle2, Download, FileCode2, FileSpreadsheet, FileText } from 'lucide-react';
import {
  ErrorStateCard,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import { useSavedLocationsQuery } from '../hooks/useWeatherQueries';
import { downloadWeatherExport } from '../services/crudApi';
import { extractApiError } from '../utils/errors';

type ExportFormat = 'json' | 'csv' | 'pdf';
type ExportScope = 'all' | 'current' | 'forecast' | 'historical' | 'air_quality' | 'locations' | 'analytics';

export function ExportCenterPage() {
  const { pushNotification } = useAppContext();
  const savedQuery = useSavedLocationsQuery({ limit: 100 });

  const [format, setFormat] = useState<ExportFormat>('csv');
  const [scope, setScope] = useState<ExportScope>('all');
  const [locationId, setLocationId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    filename: string;
    recordCount: number;
    sizeBytes: number;
    jsonPreview?: string;
  } | null>(null);

  const handleExport = async (e: FormEvent) => {
    e.preventDefault();
    if (startDate && endDate && startDate > endDate) {
      setExportErr('start_date must be on or before end_date.');
      return;
    }

    setDownloading(true);
    setExportErr(null);
    try {
      const res = await downloadWeatherExport({
        format,
        scope,
        locationId: locationId || undefined,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
      });

      const url = window.URL.createObjectURL(res.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = res.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);

      let jsonPreview: string | undefined;
      if (format === 'json') {
        const text = await res.blob.text();
        jsonPreview = text.slice(0, 2200);
      }

      setLastResult({
        filename: res.filename,
        recordCount: res.recordCount,
        sizeBytes: res.blob.size,
        jsonPreview,
      });

      pushNotification({
        level: 'success',
        title: 'Export downloaded',
        message: `${res.filename} (${res.recordCount} records)`,
      });
    } catch (err) {
      setExportErr(extractApiError(err, 'Export generation failed').message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <StatusBadge tone="emerald">Verified Record Exporter</StatusBadge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Data Export Center
        </h1>
        <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
          Generate downloadable JSON, CSV, or formatted PDF reports scoped to stored observations, forecasts, ERA5 history, air quality, or analytics.
        </p>
      </div>

      <SurfaceCard>
        <SectionHeader
          title="Configure Export Job"
          subtitle="Includes units, source attribution, and observation timestamps cleanly from SQLite records"
          icon={<Download className="h-4 w-4 text-sky-400" />}
        />

        <form onSubmit={handleExport} className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-medium text-[var(--cc-text-secondary)]">Export Format</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ['json', 'Structured JSON', FileCode2],
                  ['csv', 'Spreadsheet CSV', FileSpreadsheet],
                  ['pdf', 'Formatted PDF Report', FileText],
                ] as const
              ).map(([fmt, label, Icon]) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`cc-focus-ring flex items-center gap-3 rounded-xl border p-3.5 text-left text-xs transition ${
                    format === fmt
                      ? 'border-sky-500 bg-sky-500/15 text-[var(--cc-text-primary)]'
                      : 'border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] text-[var(--cc-text-secondary)] hover:border-sky-400/40'
                  }`}
                >
                  <Icon className="h-5 w-5 text-sky-400" />
                  <div>
                    <p className="font-semibold uppercase">{fmt}</p>
                    <p className="text-[11px] text-[var(--cc-text-muted)]">{label}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="exp-scope" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
                Dataset Scope
              </label>
              <select
                id="exp-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as ExportScope)}
                className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs"
              >
                <option value="all">All Verified Records</option>
                <option value="current">Current Live Snapshots</option>
                <option value="forecast">5-Day Forecast Snapshots</option>
                <option value="historical">Historical Reanalysis Records</option>
                <option value="air_quality">Air Quality Measurements</option>
                <option value="locations">Saved Locations Catalog</option>
                <option value="analytics">Analytics Summary</option>
              </select>
            </div>

            <div>
              <label htmlFor="exp-loc" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
                Location Filter (optional)
              </label>
              <select
                id="exp-loc"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs"
              >
                <option value="">All Stored Locations</option>
                {savedQuery.data?.items.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.customLabel || loc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-start" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
                Start Date (optional)
              </label>
              <input
                id="exp-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label htmlFor="exp-end" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
                End Date (optional)
              </label>
              <input
                id="exp-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={downloading}
              className="cc-focus-ring inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              <Download className={`h-4 w-4 ${downloading ? 'animate-bounce' : ''}`} />
              {downloading ? 'Generating Export...' : `Download ${format.toUpperCase()} Export`}
            </button>
          </div>
        </form>
      </SurfaceCard>

      {exportErr && <ErrorStateCard title="Export error" message={exportErr} />}

      {lastResult && (
        <SurfaceCard>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
              <CheckCircle2 className="h-4 w-4" /> Export Ready: {lastResult.filename}
            </div>
            <p className="font-mono-num text-xs text-[var(--cc-text-muted)]">
              Records: {lastResult.recordCount} • Size: {(lastResult.sizeBytes / 1024).toFixed(2)} KB
            </p>
          </div>
          {lastResult.jsonPreview && (
            <pre className="font-mono-num mt-3 max-h-72 overflow-auto rounded-xl border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] p-3 text-[11px] text-[var(--cc-text-secondary)]">
              {lastResult.jsonPreview}
            </pre>
          )}
        </SurfaceCard>
      )}
    </div>
  );
}
