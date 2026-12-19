import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';

export class PreferenceService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async getPreferences() {
    return this.db.appPreference.upsert({
      where: { id: 'default' },
      create: { id: 'default' },
      update: {},
    });
  }

  async updatePreferences(input: {
    temperatureUnit?: string;
    windSpeedUnit?: string;
    precipitationUnit?: string;
    autoRefreshIntervalMs?: number;
    defaultLocationId?: string | null;
  }) {
    if (input.defaultLocationId) {
      const exists = await this.db.location.findUnique({
        where: { id: input.defaultLocationId },
        select: { id: true },
      });
      if (!exists) {
        throw new AppError(
          `Default location ${input.defaultLocationId} not found`,
          404,
          'LOCATION_NOT_FOUND'
        );
      }
    }

    return this.db.appPreference.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        ...input,
      },
      update: input,
    });
  }
}

export const preferenceService = new PreferenceService();
