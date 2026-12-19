-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Location" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedKey" TEXT NOT NULL,
    "country" TEXT,
    "countryCode" TEXT,
    "admin1" TEXT,
    "postalCode" TEXT,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "elevation" DOUBLE PRECISION,
    "source" TEXT NOT NULL DEFAULT 'OPEN_METEO',
    "isFavorite" BOOLEAN NOT NULL DEFAULT false,
    "isSaved" BOOLEAN NOT NULL DEFAULT false,
    "customLabel" TEXT,
    "preferredUnits" TEXT NOT NULL DEFAULT 'metric',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeatherRecord" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "recordType" TEXT NOT NULL DEFAULT 'LIVE_SNAPSHOT',
    "queryStartDate" TEXT,
    "queryEndDate" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "temperatureC" DOUBLE PRECISION NOT NULL,
    "feelsLikeC" DOUBLE PRECISION,
    "humidityPct" DOUBLE PRECISION,
    "windSpeedKph" DOUBLE PRECISION,
    "precipitationMm" DOUBLE PRECISION,
    "uvIndex" DOUBLE PRECISION,
    "weatherCode" INTEGER,
    "conditionText" TEXT,
    "aqiUs" INTEGER,
    "aqiEu" INTEGER,
    "pm25" DOUBLE PRECISION,
    "pm10" DOUBLE PRECISION,
    "co" DOUBLE PRECISION,
    "no2" DOUBLE PRECISION,
    "so2" DOUBLE PRECISION,
    "o3" DOUBLE PRECISION,
    "dataSource" TEXT NOT NULL DEFAULT 'open-meteo',
    "rawPayloadJson" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeatherRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ForecastSnapshot" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "forecastDate" TEXT NOT NULL,
    "tempMaxC" DOUBLE PRECISION NOT NULL,
    "tempMinC" DOUBLE PRECISION NOT NULL,
    "precipitationSumMm" DOUBLE PRECISION,
    "precipitationProbMax" INTEGER,
    "windSpeedMaxKph" DOUBLE PRECISION,
    "uvIndexMax" DOUBLE PRECISION,
    "weatherCode" INTEGER,
    "conditionSummary" TEXT,
    "source" TEXT NOT NULL DEFAULT 'open-meteo',
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ForecastSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalMediaCache" (
    "id" TEXT NOT NULL,
    "locationId" TEXT,
    "provider" TEXT NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalMediaCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiCacheEntry" (
    "id" TEXT NOT NULL,
    "locationId" TEXT,
    "endpointType" TEXT NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "observationTime" TEXT,
    "payloadJson" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastAccessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hitCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ApiCacheEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiConversation" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Weather Inquiry',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "locationId" TEXT,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "intent" TEXT,
    "toolsCalledJson" TEXT,
    "sourcesJson" TEXT,
    "freshnessSummary" TEXT,
    "providerUsed" TEXT,
    "latencyMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MlPredictionLog" (
    "id" TEXT NOT NULL,
    "locationId" TEXT,
    "modelName" TEXT NOT NULL,
    "modelVersion" TEXT NOT NULL,
    "targetMetric" TEXT NOT NULL,
    "horizonLabel" TEXT NOT NULL,
    "inputFeaturesJson" TEXT NOT NULL,
    "predictedValue" DOUBLE PRECISION NOT NULL,
    "errorMarginRmse" DOUBLE PRECISION,
    "datasetVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MlPredictionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppPreference" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "temperatureUnit" TEXT NOT NULL DEFAULT 'celsius',
    "windSpeedUnit" TEXT NOT NULL DEFAULT 'kmh',
    "precipitationUnit" TEXT NOT NULL DEFAULT 'mm',
    "autoRefreshIntervalMs" INTEGER NOT NULL DEFAULT 900000,
    "defaultLocationId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeatherQueryHistory" (
    "id" TEXT NOT NULL,
    "locationId" TEXT,
    "queryType" TEXT NOT NULL,
    "queryLabel" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "startDate" TEXT,
    "endDate" TEXT,
    "cacheStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeatherQueryHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Location_normalizedKey_key" ON "Location"("normalizedKey");

-- CreateIndex
CREATE INDEX "Location_latitude_longitude_idx" ON "Location"("latitude", "longitude");

-- CreateIndex
CREATE INDEX "Location_name_idx" ON "Location"("name");

-- CreateIndex
CREATE INDEX "Location_isSaved_isFavorite_idx" ON "Location"("isSaved", "isFavorite");

-- CreateIndex
CREATE INDEX "WeatherRecord_locationId_observedAt_idx" ON "WeatherRecord"("locationId", "observedAt");

-- CreateIndex
CREATE INDEX "WeatherRecord_recordType_idx" ON "WeatherRecord"("recordType");

-- CreateIndex
CREATE INDEX "ForecastSnapshot_expiresAt_idx" ON "ForecastSnapshot"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ForecastSnapshot_locationId_forecastDate_key" ON "ForecastSnapshot"("locationId", "forecastDate");

-- CreateIndex
CREATE INDEX "ExternalMediaCache_locationId_idx" ON "ExternalMediaCache"("locationId");

-- CreateIndex
CREATE INDEX "ExternalMediaCache_expiresAt_idx" ON "ExternalMediaCache"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalMediaCache_provider_cacheKey_key" ON "ExternalMediaCache"("provider", "cacheKey");

-- CreateIndex
CREATE UNIQUE INDEX "ApiCacheEntry_cacheKey_key" ON "ApiCacheEntry"("cacheKey");

-- CreateIndex
CREATE INDEX "ApiCacheEntry_endpointType_expiresAt_idx" ON "ApiCacheEntry"("endpointType", "expiresAt");

-- CreateIndex
CREATE INDEX "ApiCacheEntry_locationId_idx" ON "ApiCacheEntry"("locationId");

-- CreateIndex
CREATE INDEX "AiMessage_conversationId_createdAt_idx" ON "AiMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "MlPredictionLog_locationId_createdAt_idx" ON "MlPredictionLog"("locationId", "createdAt");

-- CreateIndex
CREATE INDEX "WeatherQueryHistory_createdAt_idx" ON "WeatherQueryHistory"("createdAt");

-- CreateIndex
CREATE INDEX "WeatherQueryHistory_queryType_idx" ON "WeatherQueryHistory"("queryType");

-- CreateIndex
CREATE INDEX "WeatherQueryHistory_locationId_idx" ON "WeatherQueryHistory"("locationId");

-- AddForeignKey
ALTER TABLE "WeatherRecord" ADD CONSTRAINT "WeatherRecord_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForecastSnapshot" ADD CONSTRAINT "ForecastSnapshot_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalMediaCache" ADD CONSTRAINT "ExternalMediaCache_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiCacheEntry" ADD CONSTRAINT "ApiCacheEntry_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlPredictionLog" ADD CONSTRAINT "MlPredictionLog_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeatherQueryHistory" ADD CONSTRAINT "WeatherQueryHistory_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
