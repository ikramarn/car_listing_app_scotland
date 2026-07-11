import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { API_CONFIG } from './config';
import { decodeJwt } from './jwt';

interface AuthState {
  token: string | null;
  userId: string | null;
  accountType: string | null;
}

let authState: AuthState = { token: null, userId: null, accountType: null };

export function setAuthToken(token: string | null): void {
  if (!token) {
    authState = { token: null, userId: null, accountType: null };
    return;
  }
  const payload = decodeJwt(token);
  authState = {
    token,
    userId: payload?.userId || payload?.sub || null,
    accountType: payload?.accountType || null,
  };
}

export function getAuthState(): AuthState {
  return authState;
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_CONFIG.baseURL,
  timeout: API_CONFIG.timeout,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (authState.token) {
      config.headers.Authorization = `Bearer ${authState.token}`;
      // Local dev: gateway doesn't decode JWT, so inject identity headers here.
      if (authState.userId) {
        config.headers['X-User-ID'] = authState.userId;
      }
      if (authState.accountType) {
        config.headers['X-Account-Type'] = authState.accountType;
      }
    }
    return config;
  },
  (error) => Promise.reject(error),
);

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      authState = { token: null, userId: null, accountType: null };
    }
    return Promise.reject(error);
  },
);
