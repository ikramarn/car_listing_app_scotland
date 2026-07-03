/**
 * API configuration for the Scotland Vehicle Marketplace mobile app.
 * Validates: Requirements 14.1, 14.2
 */

export const API_CONFIG = {
  /** Base URL for the API Gateway */
  baseURL: process.env.API_BASE_URL || 'https://api.svm.example.com',

  /** Request timeout in milliseconds */
  timeout: 10_000,

  /** API version prefix */
  version: 'v1',
} as const;
