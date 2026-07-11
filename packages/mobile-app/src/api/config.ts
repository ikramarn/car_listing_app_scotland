/**
 * API configuration.
 * Points to the local API Gateway running on the developer's PC.
 */
export const API_CONFIG = {
  baseURL: process.env.EXPO_PUBLIC_API_URL || 'http://10.0.0.109:30080',
  timeout: 10_000,
} as const;
