import { apiClient } from './client';

export interface ListingItem {
  id: string;
  make?: string;
  model?: string;
  year?: number;
  fuel_type?: string;
  colour?: string;
  asking_price: number;
  postcode: string;
  contact_phone?: string;
  condition?: string;
  registration_number?: string;
  description?: string;
  dvla_verified?: boolean;
  status?: string;
  created_at: string;
  primary_thumb_url?: string;
  view_count?: number;
  user_id?: string;
}

export interface SearchResult {
  results: ListingItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SearchParams {
  make?: string;
  model?: string;
  min_price?: number;
  max_price?: number;
  min_year?: number;
  max_year?: number;
  condition?: string;
  location?: string;
  sort?: 'price_asc' | 'price_desc' | 'date_desc';
  page?: number;
}

export interface CreateListingPayload {
  registration_number: string;
  make?: string;
  model?: string;
  year?: number;
  fuel_type?: string;
  colour?: string;
  condition: 'excellent' | 'good' | 'fair' | 'poor';
  asking_price: number;
  contact_phone: string;
  postcode: string;
  description?: string;
}

export async function searchListings(params: SearchParams = {}): Promise<SearchResult> {
  const res = await apiClient.get<SearchResult>('/listings', { params });
  return res.data;
}

export async function getListing(id: string): Promise<ListingItem> {
  const res = await apiClient.get<ListingItem>(`/listings/${id}`);
  return res.data;
}

export async function createListing(payload: CreateListingPayload): Promise<{ id: string }> {
  const res = await apiClient.post<{ id: string }>('/listings', payload);
  return res.data;
}

export async function updateListing(id: string, patch: Partial<CreateListingPayload>): Promise<void> {
  await apiClient.patch(`/listings/${id}`, patch);
}

export async function deleteListing(id: string): Promise<void> {
  await apiClient.delete(`/listings/${id}`);
}

export async function markSold(id: string): Promise<void> {
  await apiClient.post(`/listings/${id}/sold`);
}

export async function likeListing(id: string): Promise<void> {
  await apiClient.post(`/listings/${id}/like`);
}

export async function unlikeListing(id: string): Promise<void> {
  await apiClient.delete(`/listings/${id}/like`);
}

export interface SavedResult {
  results: ListingItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function getSavedListings(page = 1): Promise<SavedResult> {
  const res = await apiClient.get<SavedResult>('/listings/saved', { params: { page } });
  return res.data;
}
