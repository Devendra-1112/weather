export type MlTargetVariable =
  | 'temperature_celsius'
  | 'feels_like_celsius'
  | 'humidity'
  | 'wind_kph'
  | 'precip_mm';

export type AnalyticsVariable =
  | 'temperature_celsius'
  | 'feels_like_celsius'
  | 'humidity'
  | 'wind_kph'
  | 'precip_mm'
  | 'pressure_mb'
  | 'air_quality_PM2.5'
  | 'air_quality_Ozone';

export type AnomalyCategory =
  | 'data_quality_error'
  | 'statistical_anomaly'
  | 'potentially_unusual_meteorological_event';

export interface HorizonFeasibilityItem {
  supported: boolean;
  reason?: string;
  min_lead_hours?: number;
  max_lead_hours?: number;
  split_gap_hours?: number;
}

export interface MlStatusResponse {
  success: boolean;
  status: 'ready' | 'models_not_loaded';
  message?: string;
  model_version?: string;
  trained_at_utc?: string;
  eligible_cities_count: number;
  supported_targets: MlTargetVariable[];
  horizon_feasibility: Record<string, HorizonFeasibilityItem>;
  isolation_forest_ready: boolean;
}

export interface RegressionMetricSet {
  n_samples: number;
  mae: number;
  rmse: number;
  medae: number;
  r2: number | null;
  mape_pct: number | null;
}

export interface MlForecastRequest {
  location?: string;
  latitude?: number;
  longitude?: number;
  target_variable: MlTargetVariable;
  horizon: '24h';
  use_live_sdk_origin?: boolean;
}

export interface MlForecastResponse {
  success: boolean;
  data: {
    location: {
      city_id: string;
      country: string;
      location_name: string;
      latitude: number;
      longitude: number;
      timezone: string;
      observation_count: number;
      last_observed_utc: string;
      distance_km: number;
    };
    target_variable: MlTargetVariable;
    forecast_horizon: string;
    prediction: {
      value: number;
      unit: string;
      origin_observed_value: number | null;
    };
    confidence_interval_90pct: {
      lower: number;
      upper: number;
      validation_residual_std: number;
      basis: string;
    };
    model_name: string;
    model_version: string;
    beats_baselines_on_test: boolean;
    training_data_range: [string, string];
    evaluation_metrics: {
      selected_model_test: RegressionMetricSet;
      persistence_baseline_test: RegressionMetricSet;
    };
    prediction_timestamp: {
      generated_at_utc: string;
      origin_timestamp_utc: string;
      target_timestamp_utc: string;
    };
    data_provenance: {
      prediction_kind: string;
      origin_features_source: string;
      training_dataset: string;
      raw_dataset_sha256: string | null;
      note: string;
    };
  };
}

export interface MlModelTargetBenchmark {
  target_variable: MlTargetVariable;
  horizon: string;
  selected_model: string;
  best_ml_candidate: string;
  beats_all_baselines_on_test: boolean;
  artifact_file: string;
  artifact_sha256: string;
  uncertainty: {
    val_residual_std: number;
    empirical_90pct_interval_offsets: [number, number];
  };
  splits: {
    train_rows: number;
    val_rows: number;
    test_rows: number;
    train_range_utc: [string, string];
    val_range_utc: [string, string];
    test_range_utc: [string, string];
    gap_hours_train_val: number;
    gap_hours_val_test: number;
  };
  benchmarks: Record<
    string,
    {
      val: RegressionMetricSet;
      test: RegressionMetricSet;
      feature_importance_top15?: Array<{ feature: string; importance: number }>;
    }
  >;
  per_city_evaluation: {
    evaluated_cities_count: number;
    best_5_cities_by_rmse: Array<RegressionMetricSet & { city_id: string }>;
    challenging_5_cities_by_rmse: Array<RegressionMetricSet & { city_id: string }>;
  };
  arima_benchmark_sample: Array<{
    city_id: string;
    test_samples: number;
    arima_1_1_1?: RegressionMetricSet;
    persistence_same_window?: RegressionMetricSet;
    error?: string;
  }>;
}

export interface MlMetricsResponse {
  success: boolean;
  data: {
    model_version?: string;
    trained_at_utc?: string;
    supported_targets?: MlTargetVariable[];
    horizon_feasibility?: Record<string, HorizonFeasibilityItem>;
    models_by_target?: Record<string, MlModelTargetBenchmark>;
  } & Partial<Record<MlTargetVariable, MlModelTargetBenchmark>>;
}

export interface MlModelsResponse {
  success: boolean;
  data: {
    model_version: string;
    trained_at_utc: string;
    random_seed: number;
    raw_dataset_sha256: string | null;
    cleaned_dataset_sha256: string | null;
    eligible_cities_count: number;
    feature_columns: string[];
    horizon_feasibility: Record<string, HorizonFeasibilityItem>;
    models: Record<string, unknown>;
  };
}

export interface AnomalyFinding {
  location: string;
  timestamp: string;
  variable: string;
  observed_value: number | null;
  category: AnomalyCategory;
  detection_method: string;
  severity: string;
  anomaly_score: number;
  explanation: string;
  data_source: string;
}

export interface AnomalySummaryResponse {
  success: boolean;
  data: {
    generated_at_utc: string;
    raw_rows_audited: number;
    cleaned_eligible_rows_audited: number;
    isolation_forest_model: {
      artifact_file: string;
      train_rows: number;
      features: string[];
      contamination: number;
      flagged_eligible_observations_count: number;
      flagged_pct: number;
    };
    counts_by_category: {
      data_quality_error: number;
      potentially_unusual_meteorological_event: number;
      rolling_14d_temperature_statistical_anomalies: number;
      isolation_forest_multivariate_anomalies: number;
    };
    data_quality_errors_all: AnomalyFinding[];
    top_meteorological_events_sample: AnomalyFinding[];
    top_rolling_statistical_anomalies: AnomalyFinding[];
    top_isolation_forest_anomalies: AnomalyFinding[];
  };
}

export interface AnomalyDetectResponse {
  success: boolean;
  data: {
    observations_evaluated: number;
    isolation_forest_applied: boolean;
    total_anomalies_detected: number;
    counts_by_category: Record<AnomalyCategory, number>;
    anomalies: AnomalyFinding[];
  };
}

export interface AnalyticsTrendsResponse {
  success: boolean;
  data: {
    observation_kind: string;
    scope: string;
    matched_city: {
      city_id: string;
      country: string;
      location_name: string;
      latitude: number;
      longitude: number;
    } | null;
    variable: AnalyticsVariable;
    sample_size: number;
    unique_dates_covered: number;
    date_range: [string, string];
    calendar_span_days: number;
    summary_stats: {
      mean: number;
      median: number;
      std: number;
      min: number;
      max: number;
      linear_slope_per_year: number | null;
    };
    monthly_trends: Array<{
      year_month: string;
      sample_count: number;
      mean: number;
      min: number;
      max: number;
    }>;
    seasonal_patterns: Array<{
      season: string;
      sample_count: number;
      mean: number;
      std: number;
      min: number;
      max: number;
    }>;
    spearman_corr_with_pm2_5: Record<string, number>;
    anomaly_summary_counts: Record<string, number> | null;
    caveat: string;
  };
}

export interface CityCompareAnalyticsResponse {
  success: boolean;
  data: {
    observation_kind: string;
    cities: Array<{
      city: {
        city_id: string;
        country: string;
        location_name: string;
        latitude: number;
        longitude: number;
      };
      sample_size: number;
      date_range: [string, string];
      temperature_c: {
        mean: number;
        median: number;
        std: number;
        min: number;
        max: number;
        linear_slope_per_year: number | null;
      };
      precip_mm: {
        mean: number;
        median: number;
        std: number;
        min: number;
        max: number;
        linear_slope_per_year: number | null;
      };
      pm2_5: {
        mean: number;
        median: number;
        std: number;
        min: number;
        max: number;
        linear_slope_per_year: number | null;
      };
    }>;
    caveat: string;
  };
}
