/**
 * TravelPulse API Client
 * Wraps all fetch calls to the Express + MongoDB backend.
 * Falls back gracefully if the server is offline (dev convenience).
 */

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

// ─── Token helpers ─────────────────────────────────────────────────────────────
export const getToken = (): string | null => localStorage.getItem('tp_jwt_token');
export const setToken = (t: string): void => { localStorage.setItem('tp_jwt_token', t); };
export const clearToken = (): void => { localStorage.removeItem('tp_jwt_token'); localStorage.removeItem('tp_auth_user'); };

function authHeaders(): Record<string, string> {
  const token = getToken();
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  requiresAuth = false
): Promise<T> {
  const headers = requiresAuth ? authHeaders() : { 'Content-Type': 'application/json' };
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || `HTTP ${res.status}`);
  }
  return data as T;
}

// ─── Shared response types ─────────────────────────────────────────────────────
export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  pagination: { total: number; page: number; limit: number; pages: number };
}

// ─── Auth ──────────────────────────────────────────────────────────────────────
export interface AuthUser {
  _id: string;
  name: string;
  email: string;
  role: 'customer' | 'super_admin';
  phone?: string;
}

export interface AuthPayload {
  success: boolean;
  token: string;
  user: AuthUser;
}

export const authApi = {
  register: (name: string, email: string, password: string, phone?: string) =>
    request<AuthPayload>('POST', '/auth/register', { name, email, password, phone }),

  login: (email: string, password: string) =>
    request<AuthPayload>('POST', '/auth/login', { email, password }),

  me: () => request<ApiResponse<AuthUser>>('GET', '/auth/me', undefined, true),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<ApiResponse<null>>('POST', '/auth/change-password', { currentPassword, newPassword }, true)
};

// ─── Holiday Packages ──────────────────────────────────────────────────────────
export interface ApiHolidayPackage {
  _id: string;
  title: string;
  destination: string;
  destinationType: 'domestic' | 'international';
  region: string;
  theme: string;
  category: string;
  durationDays: number;
  durationNights: number;
  departureCities: string[];
  basePrice: number;
  sellingPrice?: number;
  heroImage: string;
  galleryImages: string[];
  highlights: string[];
  inclusions: string[];
  exclusions: string[];
  hotelTiers: { standard?: string; deluxe?: string; luxury?: string };
  days: Array<{
    dayNumber: number;
    dayTitle: string;
    destination?: string;
    currentActivity?: { title: string; duration?: string; priceDelta: number; image?: string; description?: string };
    alternativeActivities?: Array<{ title: string; duration?: string; priceDelta: number; image?: string; description?: string }>;
    hotelName?: string;
    hotelTier?: string;
    mealsIncluded?: string[];
  }>;
  isBestSeller: boolean;
  isFeatured: boolean;
  isTrending: boolean;
  isActive: boolean;
  rating?: number;
  reviewCount?: number;
  discountPercent: number;
  cancellationPolicy: string;
  tags: string[];
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PackageFilters {
  search?: string;
  destinationType?: 'domestic' | 'international' | 'all';
  theme?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  isBestSeller?: boolean;
  isFeatured?: boolean;
  isTrending?: boolean;
  sort?: 'recommended' | 'price_asc' | 'price_desc' | 'duration_asc' | 'duration_desc' | 'newest';
  page?: number;
  limit?: number;
}

export const packagesApi = {
  list: (filters: PackageFilters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v !== undefined && v !== '') params.set(k, String(v)); });
    return request<PaginatedResponse<ApiHolidayPackage>>('GET', `/packages?${params.toString()}`);
  },

  featured: () => request<ApiResponse<ApiHolidayPackage[]>>('GET', '/packages/featured'),

  getById: (id: string) => request<ApiResponse<ApiHolidayPackage>>('GET', `/packages/${id}`),

  create: (data: Partial<ApiHolidayPackage>) =>
    request<ApiResponse<ApiHolidayPackage>>('POST', '/packages', data, true),

  update: (id: string, data: Partial<ApiHolidayPackage>) =>
    request<ApiResponse<ApiHolidayPackage>>('PUT', `/packages/${id}`, data, true),

  patch: (id: string, data: Partial<ApiHolidayPackage>) =>
    request<ApiResponse<ApiHolidayPackage>>('PATCH', `/packages/${id}`, data, true),

  remove: (id: string) =>
    request<ApiResponse<null>>('DELETE', `/packages/${id}`, undefined, true),

  uploadImage: async (file: File): Promise<ApiResponse<{ url: string }>> => {
    const token = getToken();
    const formData = new FormData();
    formData.append('file', file);
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${BASE_URL}/packages/upload-image`, { method: 'POST', headers, body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return data;
  },

  extractFromPdf: async (file: File): Promise<ApiResponse<Partial<ApiHolidayPackage>>> => {
    const token = getToken();
    const formData = new FormData();
    formData.append('file', file);
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${BASE_URL}/packages/extract-from-pdf`, {
      method: 'POST',
      headers,
      body: formData
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || `HTTP ${res.status}`);
    }
    return data;
  }
};

// ─── Bookings ──────────────────────────────────────────────────────────────────
export interface ApiBooking {
  _id: string;
  bookingRef: string;
  packageId: string | ApiHolidayPackage;
  packageTitle: string;
  packageDestination: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  travelDateFrom: string;
  travelDateTo?: string;
  rooms: number;
  adults: number;
  children: number;
  hotelTierSelected: 'standard' | 'deluxe' | 'luxury';
  departureCitySelected: string;
  basePricePerPerson: number;
  markup: number;
  discountPercent: number;
  totalAmountUSD: number;
  status: 'inquiry_received' | 'customizing' | 'quote_sent' | 'confirmed' | 'cancelled' | 'completed';
  activitySwaps: Array<{ dayNumber: number; chosenActivityId: string; chosenActivityTitle: string; priceDelta: number }>;
  specialRequests?: string;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBookingPayload {
  packageId: string;
  customerPhone: string;
  customerName?: string;
  customerEmail?: string;
  travelDateFrom: string;
  travelDateTo?: string;
  adults?: number;
  children?: number;
  rooms?: number;
  hotelTierSelected?: 'standard' | 'deluxe' | 'luxury';
  departureCitySelected?: string;
  activitySwaps?: Array<{ dayNumber: number; chosenActivityId: string; chosenActivityTitle: string; priceDelta: number }>;
  specialRequests?: string;
  promoCode?: string;
  hasOtherOfferApplied?: boolean;
}

export const bookingsApi = {
  create: (data: CreateBookingPayload) =>
    request<ApiResponse<ApiBooking>>('POST', '/bookings', data, true),

  myBookings: () => request<ApiResponse<ApiBooking[]>>('GET', '/bookings/my', undefined, true),

  track: (ref: string) => request<ApiResponse<ApiBooking>>('GET', `/bookings/track/${encodeURIComponent(ref)}`),

  getById: (id: string) => request<ApiResponse<ApiBooking>>('GET', `/bookings/${id}`, undefined, true),

  updateStatus: (id: string, status: string, adminNotes?: string) =>
    request<ApiResponse<ApiBooking>>('PATCH', `/bookings/${id}/status`, { status, adminNotes }, true),

  delete: (id: string) =>
    request<ApiResponse<null>>('DELETE', `/bookings/${id}`, undefined, true)
};

// ─── Admin ─────────────────────────────────────────────────────────────────────
export interface DashboardStats {
  totalPackages: number;
  activePackages: number;
  totalBookings: number;
  confirmedBookings: number;
  pendingBookings: number;
  totalCustomers: number;
  totalRevenue: number;
}

export const adminApi = {
  dashboard: () => request<ApiResponse<{ stats: DashboardStats; recentBookings: ApiBooking[] }>>('GET', '/admin/dashboard', undefined, true),

  allBookings: (params: { status?: string; page?: number; limit?: number; search?: string; sort?: string } = {}) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') q.set(k, String(v)); });
    return request<PaginatedResponse<ApiBooking>>('GET', `/admin/bookings?${q.toString()}`, undefined, true);
  },

  exportBookings: async (payload: {
    format: 'csv' | 'xlsx';
    scope: 'filtered' | 'all';
    filters?: { status?: string; search?: string; sort?: string };
    columns: string[];
    background?: boolean;
  }): Promise<{ async: boolean; blob?: Blob; filename?: string; job?: any }> => {
    const token = getToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${BASE_URL}/admin/bookings/export`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    if (res.status === 202) {
      const json = await res.json();
      return { async: true, job: json.data };
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: `Export failed (${res.status})` }));
      throw new Error(err.message || 'Export failed');
    }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const match = cd.match(/filename="([^"]+)"/);
    return { async: false, blob, filename: match?.[1] || `bookings.${payload.format}` };
  },

  listExports: () => request<ApiResponse<any[]>>('GET', '/admin/exports', undefined, true),

  downloadExport: async (id: string, filename: string) => {
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${BASE_URL}/admin/exports/${id}/download`, { headers });
    if (!res.ok) throw new Error('Download failed');
    return { blob: await res.blob(), filename };
  },

  allUsers: () => request<ApiResponse<AuthUser[]>>('GET', '/admin/users', undefined, true),

  allPackages: (params: {
    search?: string;
    destination?: string;
    status?: string;
    duration?: string;
    minPrice?: string;
    maxPrice?: string;
    sort?: string;
    page?: number;
    limit?: number;
  } = {}) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') q.set(k, String(v)); });
    return request<PaginatedResponse<ApiHolidayPackage> & { facets?: { destinations: string[] } }>('GET', `/admin/packages?${q.toString()}`, undefined, true);
  },

  toggleUser: (id: string) =>
    request<ApiResponse<AuthUser>>('PATCH', `/admin/users/${id}/toggle`, undefined, true)
};

// ─── Promo Codes (Repeat Customer & Scoped Offers) ───────────────────────────
export const promosApi = {
  validate: (payload: {
    code: string;
    packageId: string;
    bookingAmountUSD: number;
    customerEmail?: string;
    customerPhone?: string;
    hasOtherOfferApplied?: boolean;
  }) => request<ApiResponse<any>>('POST', '/promos/validate', payload),
  list: (params: { search?: string; active?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.search) q.set('search', params.search);
    if (params.active) q.set('active', params.active);
    return request<ApiResponse<any[]>>('GET', `/promos?${q.toString()}`, undefined, true);
  },
  redemptions: () => request<ApiResponse<any[]>>('GET', '/promos/redemptions/all', undefined, true),
  create: (data: any) => request<ApiResponse<any>>('POST', '/promos', data, true),
  patch: (id: string, data: any) => request<ApiResponse<any>>('PATCH', `/promos/${id}`, data, true),
  remove: (id: string) => request<ApiResponse<void>>('DELETE', `/promos/${id}`, undefined, true)
};

// ─── Config ────────────────────────────────────────────────────────────────────
export interface ApiHolidayConfig {
  groupDiscountPercent: number;
  tourManagerIncludedByDefault: boolean;
  supportHelpline: string;
  whatsappInquiryNumber: string;
  enableInstantBooking: boolean;
  heroHeadline: string;
  heroSubheading: string;
  featuredDestinations: Array<{ name: string; imageUrl: string }> | string[];
  announcementBanner?: string;
  announcementBannerEnabled: boolean;
  assuranceTitle?: string;
  assuranceBadges?: string[];
  trustPillars?: Array<{ icon: string; title: string; description: string }>;
  loyaltyPointsRate?: number;
  hotelTierMultiplierComfort?: number;
  hotelTierMultiplierSuperior?: number;
  hotelTierMultiplierLuxury?: number;
}

export interface ApiHolidayConfigAdmin extends ApiHolidayConfig {
  partnerMarkupPercent: number;
}

export const configApi = {
  getPublic: () => request<ApiResponse<ApiHolidayConfig>>('GET', '/config/holiday'),

  getAdmin: () => request<ApiResponse<ApiHolidayConfigAdmin>>('GET', '/config/holiday/admin', undefined, true),

  update: (data: Partial<ApiHolidayConfigAdmin>) =>
    request<ApiResponse<ApiHolidayConfigAdmin>>('PUT', '/config/holiday', data, true)
};

export const visaConfigApi = {
  getPublic: () => request<ApiResponse<any>>('GET', '/config/visa'),
  update: (data: any) => request<ApiResponse<any>>('PUT', '/config/visa', data, true)
};

// ─── Payments ─────────────────────────────────────────────────────────────────
export const paymentsApi = {
  createOrder: (bookingId: string) =>
    request<ApiResponse<{ orderId: string; amount: number; currency: string; key: string }>>('POST', '/payments/create-order', { bookingId }, true),
  verify: (bookingId: string) =>
    request<ApiResponse<ApiBooking>>('POST', '/payments/verify', { bookingId }, true)
};

// ─── Visas (Atlys e-Visa & Sticker Visa Engine) ───────────────────────────────
export const visasApi = {
  list: (params: { category?: string; search?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.search) qs.set('search', params.search);
    return request<ApiResponse<any[]>>('GET', `/visas?${qs.toString()}`);
  },
  getById: (id: string) => request<ApiResponse<any>>('GET', `/visas/${id}`),
  create: (data: any) => request<ApiResponse<any>>('POST', '/visas', data, true),
  patch: (id: string, data: any) => request<ApiResponse<any>>('PATCH', `/visas/${id}`, data, true),
  remove: (id: string) => request<ApiResponse<void>>('DELETE', `/visas/${id}`, undefined, true),
  parseMrz: (mrzLine1: string, mrzLine2: string, travelDate?: string) =>
    request<ApiResponse<any>>('POST', '/visas/parse-mrz', { mrzLine1, mrzLine2, travelDate })
};

export const visaAppsApi = {
  create: (data: any) => request<ApiResponse<any>>('POST', '/visa-applications', data),
  track: (trackingId: string) => request<ApiResponse<any>>('GET', `/visa-applications/track/${encodeURIComponent(trackingId)}`),
  pay: (id: string) => request<ApiResponse<any>>('POST', `/visa-applications/${id}/pay`, {}),
  createOrder: (id: string) => request<ApiResponse<{ orderId: string; amount: number; currency: string; key: string }>>('POST', `/visa-applications/${id}/create-order`, {}),
  verifyPayment: (id: string, payload: Record<string, string> = {}) => request<ApiResponse<any>>('POST', `/visa-applications/${id}/verify-payment`, payload),
  uploadDoc: async (file: File): Promise<{ url: string; filename: string } | null> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${BASE_URL}/visa-applications/upload-doc`, { method: 'POST', body: fd });
    const json = await res.json();
    return json.success ? json.data : null;
  },
  listAll: (params: { status?: string; flowType?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.flowType && params.flowType !== 'all') qs.set('flowType', params.flowType);
    return request<ApiResponse<any[]>>('GET', `/visa-applications?${qs.toString()}`, undefined, true);
  },
  updateStatus: (id: string, data: { status?: string; courierAwb?: string; adminNotes?: string; note?: string; issuedVisaPdfUrl?: string; rejectionReason?: string }) =>
    request<ApiResponse<any>>('PATCH', `/visa-applications/${id}/status`, data, true)
};

// ─── Health ────────────────────────────────────────────────────────────────────
export const checkApiHealth = async (): Promise<boolean> => {
  try {
    const res = await fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
};
