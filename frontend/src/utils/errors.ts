import axios from 'axios';

export interface ParsedApiError {
  code: string;
  message: string;
  status?: number;
  details?: unknown;
}

export function extractApiError(err: unknown, fallbackMessage = 'Request failed'): ParsedApiError {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    const data = err.response?.data as
      | {
          error?: { code?: string; message?: string; details?: unknown };
          detail?: { error?: { code?: string; message?: string; details?: unknown } };
          message?: string;
        }
      | undefined;

    const structured = data?.error ?? data?.detail?.error;
    if (structured?.message) {
      return {
        code: structured.code ?? `HTTP_${status ?? 'ERROR'}`,
        message: structured.message,
        status,
        details: structured.details,
      };
    }

    if (data?.message) {
      return {
        code: `HTTP_${status ?? 'ERROR'}`,
        message: data.message,
        status,
      };
    }

    if (err.code === 'ECONNABORTED') {
      return {
        code: 'REQUEST_TIMEOUT',
        message: 'Upstream request timed out. Please retry shortly.',
        status: 504,
      };
    }

    return {
      code: err.code ?? 'NETWORK_ERROR',
      message: err.message || fallbackMessage,
      status,
    };
  }

  if (err instanceof Error) {
    return {
      code: 'CLIENT_ERROR',
      message: err.message || fallbackMessage,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: fallbackMessage,
  };
}
