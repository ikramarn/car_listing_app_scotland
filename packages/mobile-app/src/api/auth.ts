import { apiClient } from './client';

export interface RegisterPayload {
  email: string;
  password: string;
  display_name: string;
  account_type: 'general' | 'trader';
  privacy_consent: boolean;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
}

export async function register(payload: RegisterPayload): Promise<{ userId: string }> {
  const res = await apiClient.post<{ userId: string }>('/auth/register', payload);
  return res.data;
}

export async function login(payload: LoginPayload): Promise<LoginResponse> {
  const res = await apiClient.post<LoginResponse>('/auth/login', payload);
  return res.data;
}

export async function logout(refreshToken: string): Promise<void> {
  await apiClient.post('/auth/logout', { refreshToken });
}
