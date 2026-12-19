import { z } from 'zod';

export const mlForecastBodySchema = z
  .object({
    location: z.string().trim().min(1).max(120).optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    target_variable: z.string().trim().min(1).max(64).default('temperature_celsius'),
    horizon: z.string().trim().min(1).max(16).default('24h'),
    use_live_sdk_origin: z.boolean().default(false),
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
    if (!data.location && !hasLat) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['location'],
        message: 'Provide either location name or both latitude and longitude',
      });
    }
  });

export const mlBatchForecastBodySchema = z.object({
  requests: z.array(mlForecastBodySchema).min(1).max(20),
});

export const mlAnomalyDetectBodySchema = z.object({
  observations: z
    .array(
      z
        .object({
          city_id: z.string().trim().max(120).optional(),
          location_name: z.string().trim().max(120).optional(),
          timestamp_utc: z.string().trim().max(64).optional(),
          last_updated: z.string().trim().max(64).optional(),
          data_source: z.string().trim().max(80).default('api_input'),
          temperature_celsius: z.number().finite().nullable().optional(),
          feels_like_celsius: z.number().finite().nullable().optional(),
          humidity: z.number().finite().nullable().optional(),
          wind_kph: z.number().finite().nullable().optional(),
          gust_kph: z.number().finite().nullable().optional(),
          pressure_mb: z.number().finite().nullable().optional(),
          precip_mm: z.number().finite().nullable().optional(),
          air_quality_Carbon_Monoxide: z.number().finite().nullable().optional(),
          air_quality_Sulphur_dioxide: z.number().finite().nullable().optional(),
          'air_quality_PM2.5': z.number().finite().nullable().optional(),
          air_quality_PM10: z.number().finite().nullable().optional(),
          air_quality_Ozone: z.number().finite().nullable().optional(),
        })
        .passthrough()
    )
    .min(1)
    .max(100),
});

export const mlMetricsQuerySchema = z.object({
  target: z.string().trim().min(1).max(64).optional(),
});

export const mlTrendsQuerySchema = z.object({
  variable: z.string().trim().min(1).max(64).default('temperature_celsius'),
  city: z.string().trim().min(1).max(120).optional(),
  compare_with: z.string().trim().min(1).max(120).optional(),
});
