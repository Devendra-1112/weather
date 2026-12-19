import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import { buildCoordNormalizedKey } from '../utils/cacheManager.js';

export class LocationCrudService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async list(params: {
    page: number;
    limit: number;
    search?: string;
    isFavorite?: boolean;
    isSaved?: boolean;
    countryCode?: string;
    sortBy: 'name' | 'createdAt' | 'updatedAt';
    sortOrder: 'asc' | 'desc';
  }) {
    const where: Prisma.LocationWhereInput = {
      ...(params.isFavorite !== undefined ? { isFavorite: params.isFavorite } : {}),
      ...(params.isSaved !== undefined ? { isSaved: params.isSaved } : {}),
      ...(params.countryCode ? { countryCode: params.countryCode.toUpperCase() } : {}),
      ...(params.search
        ? {
            OR: [
              { name: { contains: params.search } },
              { country: { contains: params.search } },
              { admin1: { contains: params.search } },
              { customLabel: { contains: params.search } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.db.location.count({ where }),
      this.db.location.findMany({
        where,
        orderBy: { [params.sortBy]: params.sortOrder },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: {
          _count: {
            select: {
              weatherRecords: true,
              forecastSnapshots: true,
            },
          },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  }

  async create(input: {
    name: string;
    latitude: number;
    longitude: number;
    country?: string | null;
    countryCode?: string | null;
    admin1?: string | null;
    postalCode?: string | null;
    timezone: string;
    elevation?: number | null;
    source: string;
    isFavorite: boolean;
    isSaved: boolean;
    customLabel?: string | null;
    preferredUnits: string;
    notes?: string | null;
    upsertIfExists: boolean;
  }) {
    const normalizedKey = buildCoordNormalizedKey(input.latitude, input.longitude);
    const existing = await this.db.location.findUnique({ where: { normalizedKey } });

    if (existing && !input.upsertIfExists) {
      throw new AppError(
        `A location already exists at coordinates (${input.latitude.toFixed(4)}, ${input.longitude.toFixed(4)}) with id ${existing.id}`,
        409,
        'DUPLICATE_LOCATION',
        { existingId: existing.id, normalizedKey }
      );
    }

    if (existing) {
      return this.db.location.update({
        where: { id: existing.id },
        data: {
          name: input.name,
          country: input.country ?? existing.country,
          countryCode: input.countryCode ?? existing.countryCode,
          admin1: input.admin1 ?? existing.admin1,
          postalCode: input.postalCode ?? existing.postalCode,
          timezone: input.timezone,
          elevation: input.elevation ?? existing.elevation,
          isFavorite: input.isFavorite,
          isSaved: input.isSaved,
          customLabel: input.customLabel ?? existing.customLabel,
          preferredUnits: input.preferredUnits,
          notes: input.notes ?? existing.notes,
        },
      });
    }

    return this.db.location.create({
      data: {
        name: input.name,
        normalizedKey,
        country: input.country ?? null,
        countryCode: input.countryCode ? input.countryCode.toUpperCase() : null,
        admin1: input.admin1 ?? null,
        postalCode: input.postalCode ?? null,
        latitude: input.latitude,
        longitude: input.longitude,
        timezone: input.timezone,
        elevation: input.elevation ?? null,
        source: input.source,
        isFavorite: input.isFavorite,
        isSaved: input.isSaved,
        customLabel: input.customLabel ?? null,
        preferredUnits: input.preferredUnits,
        notes: input.notes ?? null,
      },
    });
  }

  async getById(id: string) {
    const location = await this.db.location.findUnique({
      where: { id },
      include: {
        weatherRecords: {
          orderBy: { observedAt: 'desc' },
          take: 5,
        },
        forecastSnapshots: {
          orderBy: { forecastDate: 'asc' },
          take: 5,
        },
        _count: {
          select: {
            weatherRecords: true,
            forecastSnapshots: true,
            queryHistory: true,
          },
        },
      },
    });

    if (!location) {
      throw new AppError(`Location ${id} not found`, 404, 'LOCATION_NOT_FOUND');
    }

    return location;
  }

  async update(
    id: string,
    input: {
      name?: string;
      country?: string | null;
      countryCode?: string | null;
      admin1?: string | null;
      postalCode?: string | null;
      timezone?: string;
      elevation?: number | null;
      isFavorite?: boolean;
      isSaved?: boolean;
      customLabel?: string | null;
      preferredUnits?: string;
      notes?: string | null;
    }
  ) {
    const existing = await this.db.location.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new AppError(`Location ${id} not found`, 404, 'LOCATION_NOT_FOUND');
    }

    return this.db.location.update({
      where: { id },
      data: {
        ...input,
        ...(input.countryCode ? { countryCode: input.countryCode.toUpperCase() } : {}),
      },
    });
  }

  async remove(id: string) {
    const existing = await this.db.location.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new AppError(`Location ${id} not found`, 404, 'LOCATION_NOT_FOUND');
    }

    await this.db.location.delete({ where: { id } });
    return { deletedId: id };
  }
}

export const locationCrudService = new LocationCrudService();
