/**
 * Listing entity — stored in listing_db
 */
export interface Listing {
    /** UUID primary key */
    id: string;
    /** UUID of the owning user */
    userId: string;
    /** UK registration plate number, optional */
    registrationNumber?: string;
    /** Vehicle make (manufacturer), max 50 chars */
    make?: string;
    /** Vehicle model, max 50 chars */
    model?: string;
    /** Year of manufacture (4-digit) */
    year?: number;
    /** e.g. "petrol", "diesel", "electric", "hybrid" */
    fuelType?: string;
    /** Engine displacement in cubic centimetres */
    engineSizeCc?: number;
    /** Vehicle colour */
    colour?: string;
    /** MOT expiry date */
    motExpiry?: Date;
    /** DVLA tax status string */
    taxStatus?: string;
    /** True when vehicle data was successfully retrieved from the DVLA API */
    dvlaVerified: boolean;
    /** Seller-assessed vehicle condition */
    condition: 'excellent' | 'good' | 'fair' | 'poor';
    /** Asking price in GBP; range £0.01–£999,999,999.99 */
    askingPrice: number;
    /** Seller contact phone number, 10–11 digits, optionally prefixed with +44 */
    contactPhone: string;
    /** Scottish postcode, validated against recognised area prefixes */
    postcode: string;
    /** Optional free-text description, max 2000 characters */
    description?: string;
    status: 'active' | 'sold' | 'deleted';
    /** Unique visitor view counter */
    viewCount: number;
    createdAt: Date;
    updatedAt: Date;
}
/**
 * DTO for creating a new listing (inbound from client).
 */
export interface CreateListingDto {
    registrationNumber?: string;
    make?: string;
    model?: string;
    year?: number;
    fuelType?: string;
    engineSizeCc?: number;
    colour?: string;
    motExpiry?: string;
    taxStatus?: string;
    condition: 'excellent' | 'good' | 'fair' | 'poor';
    askingPrice: number;
    contactPhone: string;
    postcode: string;
    description?: string;
}
/**
 * DTO for editing an existing listing (all fields optional).
 */
export interface UpdateListingDto {
    description?: string;
    askingPrice?: number;
    condition?: 'excellent' | 'good' | 'fair' | 'poor';
    contactPhone?: string;
}
/**
 * A single item in a paginated search result.
 */
export interface ListingSearchResultItem {
    id: string;
    make?: string;
    model?: string;
    year?: number;
    askingPrice: number;
    /** Primary photo thumbnail CDN URL */
    primaryPhotoThumbUrl?: string;
    /** Postcode area prefix (e.g. "EH", "G1") */
    postcodeArea: string;
    dvlaVerified: boolean;
    createdAt: Date;
}
/**
 * Paginated search response wrapper.
 */
export interface ListingSearchResponse {
    results: ListingSearchResultItem[];
    total: number;
    page: number;
    pageSize: number;
}
//# sourceMappingURL=listing.d.ts.map