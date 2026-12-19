import { z } from 'zod';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const [yStr, mStr, dStr] = dateStr.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const optionalBoolFilter = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    return val === true || val === 'true' || val === '1';
  });

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid UUID identifier'),
});

export const listLocationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  isFavorite: optionalBoolFilter,
  isSaved: optionalBoolFilter,
  countryCode: z.string().trim().max(8).optional(),
  sortBy: z.enum(['name', 'createdAt', 'updatedAt']).default('updatedAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const createLocationSchema = z.object({
  name: z.string().trim().min(1, 'Location name is required').max(120),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  country: z.string().trim().max(100).nullable().optional(),
  countryCode: z.string().trim().max(8).nullable().optional(),
  admin1: z.string().trim().max(120).nullable().optional(),
  postalCode: z.string().trim().max(30).nullable().optional(),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .default('UTC')
    .refine(isValidTimezone, 'Invalid IANA timezone identifier'),
  elevation: z.number().finite().min(-500).max(9000).nullable().optional(),
  source: z.string().trim().min(1).max(40).default('USER_SAVED'),
  isFavorite: z.boolean().default(false),
  isSaved: z.boolean().default(true),
  customLabel: z.string().trim().max(120).nullable().optional(),
  preferredUnits: z.enum(['metric', 'imperial']).default('metric'),
  notes: z.string().trim().max(1000).nullable().optional(),
  upsertIfExists: z.boolean().default(false),
});

export const updateLocationSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    country: z.string().trim().max(100).nullable().optional(),
    countryCode: z.string().trim().max(8).nullable().optional(),
    admin1: z.string().trim().max(120).nullable().optional(),
    postalCode: z.string().trim().max(30).nullable().optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isValidTimezone, 'Invalid IANA timezone identifier')
      .optional(),
    elevation: z.number().finite().min(-500).max(9000).nullable().optional(),
    isFavorite: z.boolean().optional(),
    isSaved: z.boolean().optional(),
    customLabel: z.string().trim().max(120).nullable().optional(),
    preferredUnits: z.enum(['metric', 'imperial']).optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

export const updatePreferencesSchema = z
  .object({
    temperatureUnit: z.enum(['celsius', 'fahrenheit']).optional(),
    windSpeedUnit: z.enum(['kmh', 'mph', 'ms']).optional(),
    precipitationUnit: z.enum(['mm', 'inch']).optional(),
    autoRefreshIntervalMs: z.number().int().min(60_000).max(86_400_000).optional(),
    defaultLocationId: z.string().uuid().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one preference field must be provided',
  });

export const listWeatherRecordsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    locationId: z.string().uuid().optional(),
    recordType: z.enum(['LIVE_SNAPSHOT', 'HISTORICAL_QUERY', 'MANUAL_LOG']).optional(),
    dataSource: z.string().trim().max(80).optional(),
    startDate: z.string().trim().refine(isValidCalendarDate, 'Invalid startDate YYYY-MM-DD').optional(),
    endDate: z.string().trim().refine(isValidCalendarDate, 'Invalid endDate YYYY-MM-DD').optional(),
    sortBy: z.enum(['observedAt', 'temperatureC', 'createdAt']).default('observedAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .superRefine((data, ctx) => {
    if (data.startDate && data.endDate && data.startDate > data.endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startDate'],
        message: 'startDate must be on or before endDate',
      });
    }
  });

export const createWeatherRecordSchema = z
  .object({
    locationId: z.string().uuid().optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    locationName: z.string().trim().min(1).max(120).optional(),
    recordType: z.enum(['LIVE_SNAPSHOT', 'HISTORICAL_QUERY']).default('LIVE_SNAPSHOT'),
    start_date: z.string().trim().refine(isValidCalendarDate, 'Invalid start_date').optional(),
    end_date: z.string().trim().refine(isValidCalendarDate, 'Invalid end_date').optional(),
    includeAirQuality: z.boolean().default(true),
    notes: z.string().trim().max(1000).nullable().optional(),
    // Optional direct verified telemetry fields (still strictly validated & sourced)
    observedAt: z.string().datetime({ offset: true }).optional(),
    temperatureC: z.number().finite().min(-95).max(65).optional(),
    feelsLikeC: z.number().finite().min(-105).max(75).nullable().optional(),
    humidityPct: z.number().finite().min(0).max(100).nullable().optional(),
    windSpeedKph: z.number().finite().min(0).max(450).nullable().optional(),
    precipitationMm: z.number().finite().min(0).max(2000).nullable().optional(),
    uvIndex: z.number().finite().min(0).max(20).nullable().optional(),
    conditionText: z.string().trim().max(120).nullable().optional(),
    dataSource: z.string().trim().min(2).max(80).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.locationId && (data.latitude === undefined || data.longitude === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['locationId'],
        message: 'Provide either locationId or both latitude and longitude',
      });
    }
    if (data.recordType === 'HISTORICAL_QUERY' && (!data.start_date || !data.end_date)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start_date'],
        message: 'HISTORICAL_QUERY requires start_date and end_date (YYYY-MM-DD)',
      });
    }
    if (data.start_date && data.end_date && data.start_date > data.end_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start_date'],
        message: 'start_date must be on or before end_date',
      });
    }
  });

export const updateWeatherRecordSchema = z
  .object({
    notes: z.string().trim().max(1000).nullable().optional(),
    conditionText: z.string().trim().max(120).nullable().optional(),
    temperatureC: z.number().finite().min(-95).max(65).optional(),
    feelsLikeC: z.number().finite().min(-105).max(75).nullable().optional(),
    humidityPct: z.number().finite().min(0).max(100).nullable().optional(),
    windSpeedKph: z.number().finite().min(0).max(450).nullable().optional(),
    precipitationMm: z.number().finite().min(0).max(2000).nullable().optional(),
    uvIndex: z.number().finite().min(0).max(20).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided',
  });

export const listForecastRecordsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    locationId: z.string().uuid().optional(),
    fromDate: z.string().trim().refine(isValidCalendarDate, 'Invalid fromDate YYYY-MM-DD').optional(),
    toDate: z.string().trim().refine(isValidCalendarDate, 'Invalid toDate YYYY-MM-DD').optional(),
    sortBy: z.enum(['forecastDate', 'fetchedAt', 'tempMaxC']).default('forecastDate'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  })
  .superRefine((data, ctx) => {
    if (data.fromDate && data.toDate && data.fromDate > data.toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fromDate'],
        message: 'fromDate must be on or before toDate',
      });
    }
  });

export const syncForecastRecordSchema = z
  .object({
    locationId: z.string().uuid().optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    locationName: z.string().trim().min(1).max(120).optional(),
    refresh: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (!data.locationId && (data.latitude === undefined || data.longitude === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['locationId'],
        message: 'Provide either locationId or both latitude and longitude',
      });
    }
  });

export const updateForecastRecordSchema = z
  .object({
    conditionSummary: z.string().trim().max(120).nullable().optional(),
    tempMaxC: z.number().finite().min(-90).max(65).optional(),
    tempMinC: z.number().finite().min(-95).max(60).optional(),
    precipitationSumMm: z.number().finite().min(0).max(2000).nullable().optional(),
    precipitationProbMax: z.number().int().min(0).max(100).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable forecast field must be provided',
  })
  .superRefine((data, ctx) => {
    if (
      data.tempMinC !== undefined &&
      data.tempMaxC !== undefined &&
      data.tempMinC > data.tempMaxC
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tempMinC'],
        message: 'tempMinC cannot exceed tempMaxC',
      });
    }
  });

export const listQueryHistorySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  locationId: z.string().uuid().optional(),
  queryType: z.enum(['CURRENT', 'FORECAST', 'HISTORICAL', 'AIR_QUALITY', 'SEARCH']).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const exportWeatherQuerySchema = z
  .object({
    format: z.enum(['json', 'csv', 'pdf']),
    scope: z
      .enum(['all', 'current', 'forecast', 'historical', 'air_quality', 'locations', 'analytics'])
      .default('all'),
    locationId: z.string().uuid().optional(),
    start_date: z.string().trim().refine(isValidCalendarDate, 'Invalid start_date YYYY-MM-DD').optional(),
    end_date: z.string().trim().refine(isValidCalendarDate, 'Invalid end_date YYYY-MM-DD').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.start_date && data.end_date && data.start_date > data.end_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start_date'],
        message: 'start_date must be on or before end_date',
      });
    }
  });
