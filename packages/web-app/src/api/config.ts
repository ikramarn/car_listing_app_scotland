/**
 * API configuration for the Scotland Vehicle Marketplace web app.
 * Validates: Requirements 14.3
 */

export const API_CONFIG = {
  /** Base URL for the API Gateway */
  baseURL: import.meta.env.VITE_API_BASE_URL || 'https://api.svm.example.com',

  /** Request timeout in milliseconds */
  timeout: 10_000,

  /** API version prefix */
  version: 'v1',
} as const;
