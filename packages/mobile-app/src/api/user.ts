import { apiClient } from './client';

export interface UserProfile {
  userId: string;
  email: string;
  displayName: string;
  accountType: 'general' | 'trader';
  activeListingCount?: number;
  maxListings?: number;
}

export async function getMe(): Promise<UserProfile> {
  const res = await apiClient.get<UserProfile>('/auth/me');
  return res.data;
}
