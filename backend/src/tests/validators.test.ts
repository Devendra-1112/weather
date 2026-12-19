import { describe, expect, it } from 'vitest';
import {
  coordinatesQuerySchema,
  historicalQuerySchema,
  locationSearchQuerySchema,
  mapPreviewQuerySchema,
  youtubeQuerySchema,
} from '../validators/weatherValidators.js';

describe('Weather & location Zod validators', () => {
  it('validates coordinate ranges and timezone', () => {
    const valid = coordinatesQuerySchema.safeParse({
      latitude: '16.5062',
      longitude: '80.6480',
      timezone: 'Asia/Kolkata',
    });
    expect(valid.success).toBe(true);

    expect(coordinatesQuerySchema.safeParse({ latitude: '91', longitude: '80' }).success).toBe(false);
    expect(coordinatesQuerySchema.safeParse({ latitude: '16', longitude: '-181' }).success).toBe(false);
    expect(
      coordinatesQuerySchema.safeParse({
        latitude: '16.5',
        longitude: '80.6',
        timezone: 'Invalid/Timezone_XYZ',
      }).success
    ).toBe(false);
  });

  it('rejects invalid calendar dates, future dates, inverted ranges, and >366-day spans', () => {
    expect(
      historicalQuerySchema.safeParse({
        latitude: 16.5,
        longitude: 80.6,
        start_date: '2024-02-30',
        end_date: '2024-03-02',
      }).success
    ).toBe(false);

    expect(
      historicalQuerySchema.safeParse({
        latitude: 16.5,
        longitude: 80.6,
        start_date: '2024-05-10',
        end_date: '2024-05-01',
      }).success
    ).toBe(false);

    expect(
      historicalQuerySchema.safeParse({
        latitude: 16.5,
        longitude: 80.6,
        start_date: '2024-01-01',
        end_date: '2025-06-01',
      }).success
    ).toBe(false);

    expect(
      historicalQuerySchema.safeParse({
        latitude: 16.5,
        longitude: 80.6,
        start_date: '2025-01-01',
        end_date: '2099-01-05',
      }).success
    ).toBe(false);

    expect(
      historicalQuerySchema.safeParse({
        latitude: 16.5,
        longitude: 80.6,
        start_date: '1935-01-01',
        end_date: '1935-01-05',
      }).success
    ).toBe(false);

    expect(
      historicalQuerySchema.safeParse({
        latitude: 16.5,
        longitude: 80.6,
        start_date: '2025-01-01',
        end_date: '2025-01-10',
      }).success
    ).toBe(true);
  });

  it('validates location search, map-preview, and youtube queries', () => {
    expect(locationSearchQuerySchema.safeParse({ q: '' }).success).toBe(false);
    expect(locationSearchQuerySchema.safeParse({ q: 'a' }).success).toBe(false);
    expect(locationSearchQuerySchema.safeParse({ q: '---' }).success).toBe(false);
    expect(locationSearchQuerySchema.safeParse({ q: 'Vijayawada' }).success).toBe(true);

    expect(mapPreviewQuerySchema.safeParse({ latitude: 16.5 }).success).toBe(false);
    expect(mapPreviewQuerySchema.safeParse({}).success).toBe(false);
    expect(mapPreviewQuerySchema.safeParse({ location: 'Hyderabad' }).success).toBe(true);

    expect(youtubeQuerySchema.safeParse({ location: ' ' }).success).toBe(false);
    expect(youtubeQuerySchema.safeParse({ location: 'Bengaluru', maxResults: 3 }).success).toBe(true);
  });
});
