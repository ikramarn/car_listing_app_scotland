/**
 * Axios-based API client for communicating with the SVM API Gateway.
 * Attaches Authorization header from stored token.
 * Validates: Requirements 14.1, 14.2
 */

import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { API_CONFIG } from './config';

let authToken: string | null = null;

/**
 * Set the current auth token for API requests.
 */
export function setAuthToken(token: string | null): void {
  authToken = token;
}

/**
 * Get the current auth token.
 */
export function getAuthToken(): string | null {
  return authToken;
}

/**
 * Pre-configured axios instance pointing at the SVM API Gateway.
 */
export const apiClient: AxiosInstance = axios.create({
  baseURL: API_CONFIG.baseURL,
  timeout: API_CONFIG.timeout,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor: attach Authorization header if token is available
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (authToken) {
      config.headers.Authorization = `Bearer ${authToken}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// Response interceptor: handle common error patterns
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Token expired or invalid — clear stored token
      authToken = null;
    }
    return Promise.reject(error);
  },
);
