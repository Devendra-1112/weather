import { z } from 'zod';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

function isValidCalendarDate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const [yStr, mStr, dStr] = dateStr.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function isValidTimezone(tz: string): boolean {
  if (tz === 'auto') return true;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const optionalBooleanQuery = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .optional()
  .transform((val) => val === true || val === 'true' || val === '1');

export const locationSearchQuerySchema = z.object({
  q: z
    .string({ message: 'Search query parameter q is required' })
    .trim()
    .min(2, 'Query q must be at least 2 characters')
    .max(120, 'Query q must not exceed 120 characters')
    .refine((v) => !CONTROL_CHARS_RE.test(v), 'Query contains invalid control characters')
    .refine((v) => /[\p{L}\p{N}]/u.test(v), 'Query must contain alphanumeric characters'),
  count: z.coerce.number().int().min(1).max(20).default(10),
  includeLandmarks: optionalBooleanQuery,
});

export const coordinatesQuerySchema = z.object({
  latitude: z.coerce
    .number({ message: 'Valid numeric latitude is required' })
    .finite('Latitude must be finite')
    .min(-90, 'Latitude must be >= -90')
    .max(90, 'Latitude must be <= 90'),
  longitude: z.coerce
    .number({ message: 'Valid numeric longitude is required' })
    .finite('Longitude must be finite')
    .min(-180, 'Longitude must be >= -180')
    .max(180, 'Longitude must be <= 180'),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .default('auto')
    .refine(isValidTimezone, 'Invalid IANA timezone identifier'),
  locationName: z.string().trim().min(1).max(120).optional(),
  refresh: optionalBooleanQuery,
});

export const historicalQuerySchema = coordinatesQuerySchema
  .extend({
    start_date: z
      .string({ message: 'start_date (YYYY-MM-DD) is required' })
      .trim()
      .refine(isValidCalendarDate, 'start_date must be a valid YYYY-MM-DD calendar date'),
    end_date: z
      .string({ message: 'end_date (YYYY-MM-DD) is required' })
      .trim()
      .refine(isValidCalendarDate, 'end_date must be a valid YYYY-MM-DD calendar date'),
  })
  .superRefine((data, ctx) => {
    if (data.start_date < '1940-01-01') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start_date'],
        message: 'start_date cannot precede 1940-01-01 for Open-Meteo archive',
      });
    }

    const todayUtc = new Date().toISOString().slice(0, 10);
    if (data.end_date > todayUtc) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_date'],
        message: `end_date (${data.end_date}) cannot be in the future beyond ${todayUtc}`,
      });
    }

    if (data.start_date > data.end_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start_date'],
        message: 'start_date must be on or before end_date',
      });
    }

    const startMs = Date.parse(`${data.start_date}T00:00:00Z`);
    const endMs = Date.parse(`${data.end_date}T00:00:00Z`);
    const diffDays = Math.floor((endMs - startMs) / 86_400_000) + 1;
    if (diffDays > 366) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end_date'],
        message: `Date range (${diffDays} days) cannot exceed 366 days per request`,
      });
    }
  });

export const mapPreviewQuerySchema = z
  .object({
    latitude: z.coerce.number().finite().min(-90).max(90).optional(),
    longitude: z.coerce.number().finite().min(-180).max(180).optional(),
    location: z.string().trim().min(2).max(120).optional(),
    q: z.string().trim().min(2).max(120).optional(),
    zoom: z.coerce.number().int().min(1).max(20).default(12),
  })
  .superRefine((data, ctx) => {
    const hasLat = data.latitude !== undefined;
    const hasLon = data.longitude !== undefined;
    if (hasLat !== hasLon) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['latitude'],
        message: 'Both latitude and longitude must be provided together',
      });
    }
    if (!hasLat && !data.location && !data.q) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['location'],
        message: 'Provide either latitude & longitude or location/q search text',
      });
    }
  });

export const youtubeQuerySchema = z.object({
  location: z
    .string({ message: 'location query parameter is required' })
    .trim()
    .min(2, 'location must be at least 2 characters')
    .max(120, 'location must not exceed 120 characters')
    .refine((v) => !CONTROL_CHARS_RE.test(v), 'location contains invalid characters'),
  maxResults: z.coerce.number().int().min(1).max(10).default(5),
  refresh: optionalBooleanQuery,
});
