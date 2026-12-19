import type { HTMLAttributes, ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Database,
  RefreshCw,
  Sun,
  XCircle,
} from 'lucide-react';
import type { FreshnessMetadata } from '../../types/weather';
import { formatDateTime } from '../../utils/formatters';

export function SurfaceCard({
  children,
  className = '',
  ...rest
}: HTMLAttributes<HTMLElement> & {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      {...rest}
      className={`cc-surface rounded-2xl p-5 shadow-sm transition-colors ${className}`}
    >
      {children}
    </section>
  );
}

export function SectionHeader({
  title,
  subtitle,
  icon,
  action,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {icon}
          <h2 className="text-base font-semibold tracking-tight text-[var(--cc-text-primary)]">{title}</h2>
        </div>
        {subtitle && <p className="mt-0.5 text-xs text-[var(--cc-text-muted)]">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function StatusBadge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'sky' | 'emerald' | 'amber' | 'rose' | 'indigo';
}) {
  const palette: Record<typeof tone, string> = {
    neutral: 'border-slate-500/30 bg-slate-500/10 text-[var(--cc-text-secondary)]',
    sky: 'border-sky-500/30 bg-sky-500/12 text-sky-400',
    emerald: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-400',
    amber: 'border-amber-500/30 bg-amber-500/12 text-amber-400',
    rose: 'border-rose-500/30 bg-rose-500/12 text-rose-400',
    indigo: 'border-indigo-500/30 bg-indigo-500/12 text-indigo-400',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${palette[tone]}`}
    >
      {children}
    </span>
  );
}

export function FreshnessBar({
  freshness,
  label,
  onRefresh,
  refreshing = false,
}: {
  freshness?: FreshnessMetadata | null;
  label?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  if (!freshness) return null;

  const cacheTone =
    freshness.cacheStatus === 'STALE_FALLBACK'
      ? 'amber'
      : freshness.cacheStatus === 'HIT'
        ? 'indigo'
        : 'emerald';

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] px-3.5 py-2 text-xs text-[var(--cc-text-muted)]">
      <div className="flex flex-wrap items-center gap-2.5">
        {label && <span className="font-semibold text-[var(--cc-text-secondary)]">{label}</span>}
        <StatusBadge tone="sky">
          <Database className="h-3 w-3" />
          {freshness.source}
        </StatusBadge>
        <StatusBadge tone={cacheTone}>
          {freshness.isStale ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
          Cache: {freshness.cacheStatus}
        </StatusBadge>
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3" />
          Retrieved: <strong className="font-mono-num text-[var(--cc-text-secondary)]">{formatDateTime(freshness.retrievedAt)}</strong>
        </span>
        {freshness.observationTime && (
          <span>
            Observed: <strong className="font-mono-num text-[var(--cc-text-secondary)]">{formatDateTime(freshness.observationTime)}</strong>
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {freshness.isStale && (
          <span className="font-medium text-amber-400">
            Stale cache warning{freshness.staleReason ? `: ${freshness.staleReason}` : ''}
          </span>
        )}
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="cc-focus-ring inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--cc-text-secondary)] transition hover:border-sky-400 hover:text-[var(--cc-text-primary)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        )}
      </div>
    </div>
  );
}

export function SkeletonBlock({ className = 'h-24 w-full' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-slate-700/25 ${className}`} aria-hidden="true" />;
}

export function ErrorStateCard({
  title = 'Unable to load data',
  message,
  code,
  onRetry,
}: {
  title?: string;
  message: string;
  code?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-800 dark:text-rose-200"
    >
      <div className="flex items-start gap-3">
        <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-rose-900 dark:text-rose-300">{title}</p>
            {code && (
              <code className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[11px] text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                {code}
              </code>
            )}
          </div>
          <p className="mt-1 text-xs opacity-90">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="cc-focus-ring mt-3 inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-800 transition hover:bg-rose-500/25 dark:text-rose-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Request
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function EmptyStateCard({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)]/60 px-6 py-10 text-center">
      {icon && <div className="mb-3 text-[var(--cc-text-muted)]">{icon}</div>}
      <p className="text-sm font-semibold text-[var(--cc-text-primary)]">{title}</p>
      <p className="mt-1 max-w-md text-xs text-[var(--cc-text-muted)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function WeatherConditionIcon({
  category,
  description = '',
  className = 'h-6 w-6',
}: {
  category?: string;
  description?: string;
  className?: string;
}) {
  const text = `${category ?? ''} ${description}`.toLowerCase();
  if (text.includes('thunder') || text.includes('storm')) {
    return <CloudLightning className={`${className} text-amber-400`} aria-hidden="true" />;
  }
  if (text.includes('snow') || text.includes('ice') || text.includes('hail')) {
    return <CloudSnow className={`${className} text-sky-200`} aria-hidden="true" />;
  }
  if (text.includes('rain') || text.includes('drizzle') || text.includes('shower')) {
    return <CloudRain className={`${className} text-sky-400`} aria-hidden="true" />;
  }
  if (text.includes('fog') || text.includes('mist') || text.includes('haze')) {
    return <CloudFog className={`${className} text-slate-400`} aria-hidden="true" />;
  }
  if (text.includes('overcast') || text.includes('cloudy')) {
    return <Cloud className={`${className} text-slate-300`} aria-hidden="true" />;
  }
  if (text.includes('partly') || text.includes('mainly')) {
    return <CloudSun className={`${className} text-amber-300`} aria-hidden="true" />;
  }
  return <Sun className={`${className} text-amber-400`} aria-hidden="true" />;
}
