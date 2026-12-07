export type PropertyStatus = 'for-sale' | 'for-rent' | 'pending' | 'sold' | 'open-house';
export type PropertyType = 'apartment' | 'house' | 'villa' | 'office' | 'land' | 'commercial' | 'penthouse';
export type PropertyLabel = 'featured' | 'hot' | 'openhouse' | 'reduced' | 'new';

export type FieldType = 
  | 'text' 
  | 'number' 
  | 'area' 
  | 'select' 
  | 'checkbox' 
  | 'textarea' 
  | 'date' 
  | 'file' 
  | 'contact' 
  | 'range';

export type FieldGroup = 'general' | 'specs' | 'financial' | 'media' | 'private';

export interface CustomFieldDefinition {
  id: string;
  key: string; // e.g. 'energy_class'
  label: Record<string, string>; // Multi-lang labels { fr: 'Classe Énergétique', en: 'Energy Rating' }
  type: FieldType;
  group: FieldGroup;
  options?: string[]; // For select dropdowns
  unit?: string; // e.g., 'm²', 'kWh/m²', '€/mo'
  required: boolean;
  isPrivate?: boolean; // For Admin/Agents only (PRO feature)
  showInSearch?: boolean; // Can filter in Search Widget
  icon?: string; // Lucide icon name
  defaultValue?: any;
}

export type ListingLifecycleStatus = 
  | 'DRAFT' 
  | 'PENDING_REVIEW' 
  | 'PUBLISHED' 
  | 'RENTED' 
  | 'SOLD' 
  | 'ARCHIVED';

export interface PropertyImageMeta {
  url: string;
  publicId?: string;
  alt?: string;
  fingerprint?: string;
  width?: number;
  height?: number;
  bytes?: number;
  format?: string;
}

export interface PropertyStatusHistoryEntry {
  id: string;
  fromStatus: string;
  toStatus: ListingLifecycleStatus;
  changedByUserId: string;
  changedByName: string;
  changedAt: string;
  note?: string;
}

export interface Property {
  id: string;
  slug?: string;
  title: string;
  description: string;
  price: number;
  currency: string;
  period?: 'month' | 'year' | 'total'; // For rental or sale
  pricePeriod?: string;
  isNegotiable?: boolean;
  guaranteeMonths?: number; // 0 to 36 months, rental only
  advanceMonths?: number; // 0 to 36 months, rental only
  type: PropertyType;
  status: PropertyStatus;
  listingStatus?: ListingLifecycleStatus;
  isAvailable?: boolean;
  labels: PropertyLabel[];
  category: string;
  
  // Location Kinshasa
  address: string;
  city: string;
  commune?: string;
  quartier?: string;
  avenue?: string;
  referencePoint?: string;
  zipCode: string;
  country: string;
  lat: number;
  lng: number;

  // Key specs
  bedrooms: number;
  bathrooms: number;
  area: number; // in m²
  yearBuilt?: number;
  garages?: number;

  // Features & Amenities
  amenities: string[];

  // Media
  images: string[];
  imagesMeta?: PropertyImageMeta[];
  imageFingerprints?: string[];
  videoUrl?: string; // Cloudinary MP4/WebM or YouTube/Vimeo link
  videoPublicId?: string;
  videoDuration?: number; // Seconds (<= 60s)
  videoModerationStatus?: PropertyVideoStatus;
  virtualTourUrl?: string;
  floorPlanUrl?: string;
  floorPlanPublicId?: string;
  floorPlanAlt?: string;

  // Custom Fields (dynamic key-value pairs matching CustomFieldDefinition.key)
  customFields: Record<string, any>;

  // Private Fields (Admin/Agent internal notes, owner contact, lockbox)
  privateFields?: {
    ownerName?: string;
    ownerPhone?: string;
    ownerEmail?: string;
    commissionRate?: number;
    internalNotes?: string;
    keyBoxCode?: string;
  };

  // Metadata & Agent
  agentId: string;
  userId?: string;
  agencyId?: string;
  agencyName?: string;
  agencyLogo?: string;
  agencyPhone?: string;
  agencyWhatsapp?: string;
  agencyEmail?: string;
  agentName?: string;
  agentPhone?: string;
  agentWhatsapp?: string;
  agentEmail?: string;
  agentAvatar?: string;
  agentVerified?: boolean;
  agentCreatedAt?: string;
  agentLastActiveAt?: string;
  agentAvailabilitySchedule?: AvailabilitySchedule;
  advertiserRole?: UserRole;
  isIndividualSeller?: boolean;
  canContactWhatsapp?: boolean;
  whatsappRedirectUrl?: string;
  assignedAgentId?: string;
  assignedAgentName?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactWhatsapp?: string;
  createdAt: string;
  updatedAt: string;
  viewsCount: number;
  sharesCount?: number;
  whatsappClicks?: number;
  phoneCalls?: number;
  leadsCount?: number;
  lastViewedAt?: string;
  featured: boolean;
  isPremium?: boolean;
  isUrgent?: boolean;
  isSponsored?: boolean;
  boostSuspended?: boolean;
  listingTier?: 'free' | 'standard' | 'premium' | 'featured';
  boostStartedAt?: string;
  boostExpiresAt?: string;
  boostType?: BoostType | string;
  boostLabel?: string;
  boostBadgeText?: string;
  refreshBumpAt?: string;
  published: boolean;
  isSuspended?: boolean;
  suspended?: boolean;
  softHiddenByPlan?: boolean;
  softHiddenAt?: string;

  // Historique des changements de statut
  statusHistory?: PropertyStatusHistoryEntry[];

  // Modération & Détection Anti-Fraude
  fraudStatus?: FraudVerdict; // 'normal' | 'review_required' | 'suspect'
  fraudScore?: number; // 0 - 100
  fraudFlags?: FraudFlag[];
  fraudLastCheckedAt?: string;
  moderationNotes?: string;
  userReportsCount?: number;

  // Kinimmo Trust : Système de Vérification et de Confiance Immobilière
  trust_status?: 'unverified' | 'pending' | 'in_progress' | 'identity_verified' | 'pro_verified' | 'property_verified' | 'rejected' | 'expired' | 'suspended';
  trust_level?: string;
  trust_score?: number;
  trust_verified_at?: string;
  trust_expires_at?: string;
  availability_status?: 'available' | 'under_option' | 'reserved' | 'rented' | 'sold' | 'withdrawn';
  availability_confirmed_at?: string;
}

export interface VerificationDocument {
  id: string;
  type: 'passport' | 'voter_card' | 'cni' | 'rccm' | 'professional_card' | 'proof_of_address' | 'other';
  title: string;
  documentNumber: string;
  fileUrl: string;
  fileName: string;
  fileSize?: string;
  uploadedAt: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionNote?: string;
  verifiedAt?: string;
  verifiedBy?: string;
}

export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export type WeekdayKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export interface WeeklyScheduleDay {
  enabled: boolean;
  start: string; // HH:mm
  end: string;   // HH:mm
}

export type AvailabilitySchedule = Partial<Record<WeekdayKey, WeeklyScheduleDay>>;

export interface NotificationPreferences {
  configured?: boolean;
  emailAlerts?: boolean;
  whatsappAlerts?: boolean;
  inAppAlerts?: boolean;
  instantAlerts?: boolean;
  dailyDigest?: boolean;
  favoriteUpdates?: boolean;
}

export interface SocialLinks {
  facebook?: string;
  instagram?: string;
  linkedin?: string;
  tiktok?: string;
  x?: string;
}

export interface Agent {
  id: string;
  userId?: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  whatsapp?: string;
  avatar: string;
  preferredCommune?: string;
  notificationPreferences?: NotificationPreferences;
  agencyId?: string;
  agencyName?: string;
  agencyLogo?: string;
  rating: number;
  reviewCount: number;
  listingsCount: number;
  bio: string;
  specialties: string[];
  operatingCommunes?: string[];
  languages: string[];
  experienceYears?: number | null;
  professionalCardNumber?: string;
  availabilitySchedule?: AvailabilitySchedule;
  lastActiveAt?: string;
  isVerified?: boolean;
  verificationStatus?: VerificationStatus;
  verificationDocuments?: VerificationDocument[];
  verificationRequestedAt?: string;
  verifiedAt?: string;
  verifiedBy?: string;
  rejectionReason?: string;
  identityDocType?: 'passport' | 'voter_card' | 'carte_electeur' | 'cni' | 'rccm' | 'professional_card' | 'national_id' | 'rccm_license';
  identityDocNumber?: string;
  rccmOrNif?: string;
  subscriptionStatus?: 'Active' | 'Expired';
  subscriptionExpiresAt?: string;
  planId?: string;
  subscriptionPlan?: string;
  billingCycle?: 'monthly' | 'yearly' | 'trial';
  trialEndsAt?: string;
  isHidden?: boolean; // When true, hidden from public directory and visitors (Admin toggle)
}

export interface Agency {
  id: string;
  name: string;
  logo: string;
  coverImage?: string;
  address: string;
  city: string;
  commune?: string;
  communes?: string[];
  phone: string;
  whatsapp?: string;
  email: string;
  website: string;
  socialLinks?: SocialLinks;
  openingHours?: AvailabilitySchedule;
  managerName?: string;
  rccm?: string;
  idNat?: string;
  nif?: string;
  agentsCount: number;
  description: string;
  specialties?: string[];
  isVerified?: boolean;
  verificationStatus?: VerificationStatus;
  verificationDocuments?: VerificationDocument[];
  subscriptionStatus?: 'Active' | 'Expired';
  subscriptionExpiresAt?: string;
  planId?: string;
  subscriptionPlan?: string;
  billingCycle?: 'monthly' | 'yearly' | 'trial';
  trialEndsAt?: string;
  includedBoostsRemaining?: number;
  lastPaymentDate?: string;
  unpaidInvoiceId?: string;
  createdAt?: string;
  isHidden?: boolean; // When true, hidden from public directory and visitors (Admin toggle)
}

export interface SavedSearch {
  id: string;
  userId: string;
  title: string;
  filters: PropertyFilters;
  notifyFrequency: 'instant' | 'daily';
  isActive?: boolean;
  createdAt: string;
  updatedAt?: string;
  lastCheckedAt?: string | null;
  lastNotifiedAt?: string | null;
  lastMatchedCount?: number;
}

export interface InAppAlertNotification {
  id: string;
  userId: string;
  savedSearchId?: string | null;
  propertyId?: string | null;
  type: 'search_alert' | 'favorite_status' | 'system';
  title: string;
  message: string;
  link?: string | null;
  isRead: boolean;
  metadata?: Record<string, any> | null;
  createdAt: string;
}

export interface LeadRequest {
  id: string;
  propertyId: string;
  propertyTitle: string;
  agentId: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  message: string;
  requestType: 'info' | 'tour' | 'offer';
  tourDate?: string;
  tourTime?: string;
  status: 'new' | 'contacted' | 'viewing' | 'closed';
  createdAt: string;
  agencyId?: string;
  assignedAgentId?: string;
  assignedAgentName?: string;
  notes?: string;
}

export type UserRole = 'admin' | 'agent' | 'user' | 'owner' | 'agency';

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  whatsapp?: string;
  role: UserRole;
  roles?: string[];
  permissions?: string[];
  avatar: string;
  agentId?: string;
  agencyId?: string;
  agencyName?: string;
  rccmOrNif?: string; // RCCM / NIF Impôts RDC
  planId: string; // 'starter' | 'pro' | 'agency'
  subscriptionPlan?: string;
  billingCycle?: 'monthly' | 'yearly' | 'trial';
  planExpiry?: string;
  trialEndsAt?: string;
  includedBoostsRemaining?: number;
  subscriptionStatus?: 'Active' | 'Expired';
  subscriptionExpiresAt?: string;
  provider?: 'google' | 'facebook' | 'email' | 'phone';
  isVerified?: boolean;
  verificationStatus?: VerificationStatus;
  verificationDocuments?: VerificationDocument[];
  verificationRequestedAt?: string;
  verifiedAt?: string;
  verifiedBy?: string;
  rejectionReason?: string;
  emailVerified?: boolean;
  emailVerifiedAt?: string;
  pendingEmail?: string;
  phoneVerified?: boolean;
  termsAcceptedVersion?: string;
  termsAcceptedAt?: string;
  passwordUpdatedAt?: string;
  twoFactorEnabled?: boolean;
  twoFactorMethod?: 'authenticator' | 'sms' | 'email';
  kinshasaBadgeVerified?: boolean;
  identityDocType?: 'passport' | 'voter_card' | 'carte_electeur' | 'cni' | 'national_id' | 'rccm' | 'rccm_license' | 'professional_card';
  identityDocNumber?: string;
  trust_status?: 'unverified' | 'pending' | 'in_progress' | 'identity_verified' | 'pro_verified' | 'property_verified' | 'rejected' | 'expired' | 'suspended';
  trust_level?: string;
  trust_score?: number;
  trust_verified_at?: string;
  trust_expires_at?: string;
  createdAt?: string;
  lastLoginLocation?: string;
  lastActiveAt?: string;
  preferredCommune?: string;
  notificationPreferences?: NotificationPreferences;
  title?: string;
  bio?: string;
  specialties?: string[];
  operatingCommunes?: string[];
  languages?: string[];
  experienceYears?: number | null;
  professionalCardNumber?: string;
  availabilitySchedule?: AvailabilitySchedule;
  address?: string;
  website?: string;
  password?: string;
  accessPin?: string;
  agencyRole?: AgencyRole;
}

export type AgencyRole = 'agency_owner' | 'agency_manager' | 'agency_agent';

export interface AgencyCollaboratorPermissions {
  canEditAllProperties: boolean;
  canAssignProperties: boolean;
  canAssignLeads: boolean;
  canViewBilling: boolean;
  canManageTeam: boolean;
}

export interface AgencyCollaborator {
  id: string;
  agencyId: string;
  userId: string;
  name: string;
  email: string;
  phone?: string;
  whatsapp?: string;
  avatar?: string;
  role: AgencyRole;
  permissions: AgencyCollaboratorPermissions;
  status: 'active' | 'invited' | 'suspended';
  invitedAt: string;
  joinedAt?: string;
  activeListingsCount?: number;
  totalLeadsCount?: number;
}

export interface AgencyTransaction {
  id: string;
  agencyId: string;
  propertyId: string;
  propertyTitle: string;
  agentId: string;
  agentName: string;
  clientName: string;
  clientContact?: string;
  type: 'sale' | 'rent';
  amount: number;
  currency: string;
  commissionRate?: number;
  commissionAmount?: number;
  status: 'negotiating' | 'under_contract' | 'closed' | 'cancelled';
  createdAt: string;
  closedAt?: string;
  notes?: string;
}

export interface PropertyFilters {
  searchQuery?: string;
  city?: string;
  commune?: string;
  quartier?: string;
  avenue?: string;
  type?: PropertyType | 'all';
  status?: PropertyStatus | 'all';
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  minBedrooms?: number;
  minBathrooms?: number;
  minArea?: number;
  maxArea?: number;
  labels?: PropertyLabel[];
  amenities?: string[];
  customFields?: Record<string, any>;
  sortBy?: 'newest' | 'price-asc' | 'price-desc' | 'popular' | 'area-desc';
}

export type CurrencyCode = 'USD' | 'CDF' | 'EUR' | 'GBP' | 'FCFA' | 'CHF' | 'MAD' | 'AED';

export interface Currency {
  code: CurrencyCode;
  symbol: string;
  rateToEUR: number; // EUR is base
  format: string; // e.g. '{symbol}{amount}' or '{amount} {symbol}'
}

export type LanguageCode = 'fr' | 'en' | 'es' | 'ar';

export interface Language {
  code: LanguageCode;
  name: string;
  flag: string;
  dir: 'ltr' | 'rtl';
}

export type PlanAudience = 'grand_public' | 'agence' | 'promoteur' | 'entreprise';

export interface SubscriptionPlan {
  id: string;
  name: string;
  description?: string;
  audience?: PlanAudience;
  category?: 'general' | 'individual' | 'agency' | 'promoter' | 'enterprise';
  badge?: string;
  priceMonthly: number; // in USD
  priceMonthlyCDF?: number; // in CDF (Francs Congolais)
  priceYearly?: number; // in USD (annual subscription)
  priceYearlyCDF?: number; // in CDF (annual subscription)
  price_usd?: number;
  price_cdf?: number;
  price_yearly_usd?: number;
  price_yearly_cdf?: number;
  price?: number;
  currency: string;
  billingPeriod?: 'month' | 'year';
  billing_period?: string;
  trialDays?: number;
  trial_days?: number;
  maxListings: number;
  max_listings?: number;
  maxPhotos?: number;
  max_photos?: number;
  maxVideos?: number;
  max_videos?: number;
  includedBoosts?: number;
  included_boosts?: number;
  featuredListings: number;
  max_featured_listings?: number;
  agentAccounts: number;
  max_team_members?: number;
  features: string[];
  recommended?: boolean;
  isActive?: boolean;
  is_active?: boolean;
  hasVerifiedBadge?: boolean;
  has_verified_badge?: boolean;
  hasCrmLeads?: boolean;
  has_crm_leads?: boolean;
  hasPrioritySupport?: boolean;
  has_priority_support?: boolean;
}

export interface PaymentMethodConfig {
  id: string;
  provider: 'mpesa' | 'airtel' | 'orange' | 'bank_transfer' | 'card' | string;
  account_name: string;
  account_number: string;
  merchant_code?: string | null;
  instructions?: string;
  is_active: boolean;
  display_order?: number;
}

export type BoostType = 'featured' | 'premium' | 'urgent' | 'sponsorise' | 'refresh' | 'social_blast';

export interface VisibilityOption {
  id: string;
  name: string;
  slug: string;
  description: string;
  boost_type: BoostType;
  duration_days: number;
  price_usd: number;
  price_cdf: number;
  price?: number;
  priceCDF?: number;
  badge_text?: string;
  label_type?: 'À la une' | 'Sponsorisé';
  icon: string;
  is_active: boolean;
}

export interface ListingBoost {
  id: string;
  property_id: string;
  user_id: string;
  option_id: string;
  invoice_id?: string;
  status: 'pending' | 'awaiting_validation' | 'active' | 'expired' | 'suspended' | 'rejected' | 'refunded' | 'canceled';
  computed_status?: string;
  starts_at?: string;
  expires_at?: string;
  created_at: string;
  option_name?: string;
  boost_type?: BoostType;
  boost_label?: string;
  duration_days?: number;
  badge_text?: string;
  views_before?: number;
  contacts_before?: number;
  views_during?: number;
  contacts_during?: number;
  property_title?: string;
  property_price?: number;
  property_commune?: string;
}

export interface Advertisement {
  id: string;
  title: string;
  description?: string;
  advertiser_name: string;
  advertiser_contact?: string;
  advertiser_phone?: string;
  advertiser_email?: string;
  category: 'real_estate' | 'construction' | 'architecture' | 'interior_design' | 'banking' | 'insurance' | 'legal' | 'general';
  placement: 'home_hero' | 'search_top' | 'sidebar' | 'footer_banner' | 'in_feed' | 'interstitial';
  image_url: string;
  target_url: string;
  alt_text?: string;
  price_usd: number;
  start_date: string;
  end_date: string;
  impressions_count: number;
  clicks_count: number;
  is_active: boolean;
  created_at?: string;
}

export interface AdSenseConfig {
  enabled: boolean;
  clientId: string; // e.g. ca-pub-1234567890123456
  slotHero?: string;
  slotInFeed?: string;
  slotSidebar?: string;
  slotFooter?: string;
  displayMode: 'sponsors' | 'adsense' | 'hybrid';
  testMode?: boolean;
}

export interface MonetizationStats {
  invoices: {
    total_invoices?: number;
    paid_invoices?: number;
    pending_invoices?: number;
    total_revenue_usd?: number;
    total_revenue_cdf?: number;
    boost_invoices?: number;
    subscription_invoices?: number;
  };
  activeBoosts: number;
  ads: {
    active_ads?: number;
    total_impressions?: number;
    total_clicks?: number;
  };
}

export interface InvoiceItem {
  id: string;
  description: string;
  amount: number;
  quantity: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string; // e.g. 'KIN-2026-001'
  invoice_number?: string;
  targetType: 'agent' | 'agency' | 'user' | 'custom' | 'property';
  targetId: string;
  targetName: string;
  targetEmail: string;
  targetPhone?: string;
  targetNifRccm?: string;
  planId?: string; // 'pro' | 'agency' | 'custom'
  planName?: string;
  plan_name?: string;
  propertyId?: string;
  property_id?: string;
  propertyTitle?: string;
  property_title?: string;
  optionId?: string;
  option_id?: string;
  optionName?: string;
  option_name?: string;
  duration_days?: number;
  durationDays?: number;
  items: InvoiceItem[];
  subtotalAmount?: number;
  taxAmount?: number; // e.g. TVA DGI RDC 16% or 0%
  totalAmount: number;
  totalAmountCDF?: number;
  amount?: number; // convenience alias
  amount_usd?: number;
  amount_cdf?: number;
  total_amount?: number;
  total_amount_cdf?: number;
  currency: 'USD' | 'CDF';
  status: 'paid' | 'pending' | 'awaiting_validation' | 'rejected' | 'overdue' | 'cancelled' | 'failed' | 'refunded';
  billingCycle?: 'monthly' | 'yearly' | 'trial' | 'one_time';
  billing_cycle?: 'monthly' | 'yearly' | 'trial' | 'one_time';
  isTrial?: boolean;
  is_trial?: boolean;
  paymentMethod?: 'mpesa' | 'orange_money' | 'airtel_money' | 'card' | 'bank_transfer' | 'cash' | string;
  paymentMethodId?: string;
  payment_method_id?: string;
  paymentMethodProvider?: string;
  payment_method_provider?: string;
  transactionReference?: string;
  transaction_reference?: string;
  proofImageUrl?: string;
  proof_image_url?: string;
  paymentSubmittedAt?: string;
  payment_submitted_at?: string;
  rejectionReason?: string;
  rejection_reason?: string;
  refundNote?: string;
  refund_note?: string;
  refundedAt?: string;
  refund_at?: string;
  refunded_at?: string;
  refundAction?: 'revoke' | 'keep';
  refund_action?: 'revoke' | 'keep';
  receiptNumber?: string;
  receipt_number?: string;
  validatedAt?: string;
  validated_at?: string;
  validatedBy?: string;
  validated_by?: string;
  dueDate: string;
  due_date?: string;
  issuedDate?: string;
  paidAt?: string;
  paid_at?: string;
  createdAt?: string;
  created_at?: string;
  updated_at?: string;
  notes?: string;
  periodStart?: string;
  periodEnd?: string;
  period_start?: string;
  period_end?: string;
  starts_at?: string;
  expires_at?: string;
  boost_type?: string;
  boost_label?: string;
  views_before?: number;
  contacts_before?: number;
  views_during_acc?: number;
  contacts_during_acc?: number;
  extends_boost_id?: string;
  invoice_type?: 'subscription' | 'boost' | 'advertisement';
  invoiceType?: 'subscription' | 'boost' | 'advertisement';
}

export interface InAppBillingNotification {
  id: string;
  userId?: string;
  userEmail?: string;
  type: 'expiry_warning' | 'expired_downgrade' | 'payment_submitted' | 'payment_approved' | 'payment_rejected' | 'payment_refunded';
  title: string;
  message: string;
  invoiceId?: string;
  createdAt: string;
  isRead: boolean;
}

export interface TrackingConfig {
  gtmContainerId: string; // e.g. 'GTM-MBV5CSQR' or 'GTM-XXXXXXX'
  googleAnalyticsId: string; // e.g. 'G-3FYYBC6QQG' or 'G-XXXXXXX'
  metaPixelId: string; // e.g. '123456789012345'
  tiktokPixelId: string; // e.g. 'C1234567890ABCDEF'
  googleAdsId: string; // e.g. 'AW-123456789'
  googleAdsConversionLabel: string; // e.g. 'AbC-dEfGhIjK'
  isGtmEnabled: boolean;
  isMetaPixelEnabled: boolean;
  isTiktokPixelEnabled: boolean;
  isGoogleAdsEnabled: boolean;
}

export interface VipConciergeSettings {
  enabled: boolean;
  title: string;
  subtitle: string;
  phone: string;
  whatsapp: string;
  email: string;
  defaultMessage: string;
  description: string;
  workingHours?: string;
  agentMessage?: string; // Message WhatsApp pré-rempli pour Agences & Agents
  partnerMessage?: string; // Message WhatsApp pré-rempli pour Partenaires & Promoteurs
}

export interface SiteContactSettings {
  siteName: string;
  contactEmail: string;
  supportPhone: string;
  supportWhatsApp: string;
  officeAddress: string;
  workingHours: string;
  exchangeRate: number;
  exchangeRateUpdatedAt?: string;
  defaultCurrency?: string;
  domainUrl?: string;
  adminUrl?: string;
  requireCertifiedBadge?: boolean;
  autoApproveProperties?: boolean;
  featuredSlotsLimit?: number;
  virtualTourAllowedDomains?: string[];
  vipConcierge: VipConciergeSettings;
}

// Module Conciergerie Immobilière Kinimmo
export type ConciergerieProjet =
  | 'Acheter'
  | 'Louer'
  | 'Trouver un terrain'
  | 'Trouver un local commercial'
  | 'Autre';

export type ConciergerieTypeBien =
  | 'Appartement'
  | 'Maison'
  | 'Villa'
  | 'Terrain'
  | 'Bureau'
  | 'Local commercial'
  | 'Autre';

export type ConciergerieService =
  | 'Recherche de bien sur mesure'
  | 'Visite accompagnée'
  | 'Vérification de documents'
  | 'Mise en relation avec un juriste ou un notaire'
  | 'Estimation ou demande de devis sur mesure'
  | 'Autre demande'
  | 'Recherche de biens'
  | 'Organisation de visites'
  | 'Accompagnement à la location'
  | 'Accompagnement à l’achat'
  | 'Vérification des informations disponibles'
  | 'Autre';

export type ConciergeCanonicalStatus =
  | 'nouvelle'
  | 'en_cours'
  | 'proposition_envoyee'
  | 'terminee'
  | 'annulee';

export type ConciergeRequestStatus =
  | ConciergeCanonicalStatus
  | 'new'
  | 'searching'
  | 'properties_found'
  | 'visit_scheduled'
  | 'negotiation'
  | 'completed'
  | 'cancelled';

export type ConciergeProposalClientStatus = 'pending' | 'accepted' | 'rejected';

export interface ConciergeProposalRecord {
  id: string;
  request_id: string;
  property_id: string;
  match_score: number;
  match_reasons: string[];
  proposed_by?: string | null;
  proposed_by_name?: string | null;
  team_note?: string | null;
  client_status: ConciergeProposalClientStatus;
  client_comment?: string | null;
  responded_at?: string | null;
  created_at: string;
  updated_at?: string;
  property?: Partial<Property> | null;
}

export interface ConciergeMessageRecord {
  id: string;
  request_id: string;
  sender_role: 'client' | 'admin' | 'agent' | 'system';
  sender_id?: string | null;
  sender_name: string;
  message: string;
  created_at: string;
}

export interface ConciergeHistoryRecord {
  id: string;
  request_id: string;
  event_type: string;
  label: string;
  details?: string | null;
  actor_role?: string;
  actor_name?: string | null;
  created_at: string;
}

export interface ConciergeTeamMember {
  id: string;
  name: string;
  role: 'admin' | 'agent' | string;
  email?: string;
  phone?: string;
}

/**
 * Table : concierge_requests
 * Représente les demandes de conciergerie immobilière soumises par les clients
 */
export interface ConciergeRequest {
  id: string;
  user_id?: string | null;
  service_type?: string;
  project_type: string;
  property_type: string;
  commune: string;
  quartier?: string | null;
  budget_min?: number | null;
  budget_max: number;
  currency: 'USD' | 'CDF' | string;
  bedrooms?: number | null;
  bathrooms?: number | null;
  parking: boolean;
  furnished: boolean;
  services: string[];
  description?: string | null;
  full_name: string;
  phone: string;
  whatsapp?: string | null;
  email?: string;
  status: ConciergeRequestStatus;
  assigned_agent_id?: string | null;
  assigned_by?: string | null;
  assigned_at?: string | null;
  created_at: string;
  updated_at: string;

  // Correspondance automatique avec les annonces de propriétés & suivi client
  matched_property_ids?: string[];
  matched_count?: number;
  top_match_score?: number;
  proposals?: ConciergeProposalRecord[];
  messages?: ConciergeMessageRecord[];
  history?: ConciergeHistoryRecord[];
  proposals_summary?: {
    total: number;
    pending: number;
    accepted: number;
    rejected: number;
  };

  // Propriétés de compatibilité et d'enrichissement pour l'interface UI
  reference?: string;
  notes?: string | null;
  notesAdmin?: string;
  preferencesClient?: {
    remarques?: string;
  };
  assigned_agent_name?: string | null;
  projet?: ConciergerieProjet;
  typeBien?: ConciergerieTypeBien;
  localisation?: {
    commune: string;
    quartier?: string;
  };
  budget?: {
    min?: number;
    max: number;
    devise: 'USD' | 'CDF';
  };
  caracteristiques?: {
    chambres?: number;
    sallesDeBain?: number;
    parking: boolean;
    meuble: boolean;
  };
  client?: {
    nomComplet: string;
    telephone: string;
    whatsapp?: string;
    email?: string;
    message?: string;
  };
  createdAt?: string;
  updatedAt?: string;
}

export type PropertyVisitStatus =
  | 'scheduled'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'rescheduled';

/**
 * Table : property_visits
 * Planification et suivi des visites immobilières associées à une demande
 */
export interface PropertyVisit {
  id: string;
  request_id: string;
  property_id?: string | null;
  agent_id?: string | null;
  visit_date: string;
  visit_time?: string | null;
  status: PropertyVisitStatus | string;
  notes?: string | null;
  created_at: string;
  updated_at: string;

  // Métadonnées enrichies d'affichage
  property_title?: string | null;
  agent_name?: string | null;
  client_name?: string | null;
}

// Alias de type pour assurer la rétrocompatibilité
export type ConciergeRequestRecord = ConciergeRequest;
export type PropertyVisitRecord = PropertyVisit;
export type ConciergerieRequest = ConciergeRequest;

/**
 * -------------------------------------------------------------
 * TYPES DÉTECTION DES ANNONCES SUSPECTES & ANTI-FRAUDE
 * -------------------------------------------------------------
 */
export type FraudSeverity = 'low' | 'medium' | 'high' | 'critical';
export type FraudVerdict = 'normal' | 'review_required' | 'suspect'; // 🟢 Normal, 🟠 À vérifier, 🔴 Suspect

export interface FraudFlag {
  code:
    | 'SAME_PHONE_MANY_LISTINGS'
    | 'DUPLICATE_PHOTOS'
    | 'ABNORMALLY_LOW_PRICE'
    | 'IDENTICAL_LISTING'
    | 'UNUSUAL_BEHAVIOR'
    | 'SELLER_REPORTED_MULTIPLE_TIMES';
  label: string;
  severity: FraudSeverity;
  score: number;
  details: string;
}

export interface FraudAnalysisResult {
  propertyId: string;
  verdict: FraudVerdict;
  riskScore: number;
  analyzedAt: string;
  flags: FraudFlag[];
  checks: {
    samePhoneCount: number;
    duplicatePhotosFound: boolean;
    duplicatePhotoUrls: string[];
    priceAnomalyRatio?: number;
    benchmarkPrice?: number;
    identicalListingId?: string;
    identicalListingTitle?: string;
    similarityScore?: number;
    unusualKeywordsFound: string[];
    sellerReportsCount: number;
  };
  recommendation: string;
}

export interface PropertyUserReport {
  id: string;
  propertyId: string;
  propertyTitle?: string;
  agentId?: string;
  reporterName?: string;
  reporterContact?: string;
  reason: 'fake_price' | 'scam_advance_payment' | 'stolen_photos' | 'unreachable_seller' | 'already_sold' | 'other';
  reasonLabel?: string;
  comment?: string;
  createdAt: string;
  status: 'pending' | 'resolved' | 'dismissed';
}

/**
 * -------------------------------------------------------------
 * TYPES KINIMMO VISITES (Vidéos Verticales Immersives)
 * -------------------------------------------------------------
 */
export type PropertyVideoStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'hidden';

export interface PropertyVideo {
  id: string;
  propertyId: string;
  userId: string;
  videoUrl: string;
  publicId?: string;
  duration?: number;
  thumbnailUrl?: string;
  description?: string;
  status: PropertyVideoStatus;
  viewsCount: number;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;

  // Données jointes issues de l'annonce réelle
  propertyTitle?: string;
  propertyPrice?: number;
  propertyCurrency?: string;
  propertyCommune?: string;
  propertyQuartier?: string;
  propertyType?: PropertyType;
  propertyStatus?: PropertyStatus;
  propertyBedrooms?: number;
  propertyBathrooms?: number;
  propertyAddress?: string;
  propertyFeatured?: boolean;
  agentName?: string;
  agencyName?: string;
  agentPhone?: string;
  agentWhatsapp?: string;
  agentAvatar?: string;
  agentVerified?: boolean;
}

/**
 * -------------------------------------------------------------
 * TYPES CONTENUS, BLOG, PAGES LÉGALES, FAQ & QUARTIERS (P1)
 * -------------------------------------------------------------
 */
export type BlogCategory =
  | 'guide_achat'
  | 'guide_location'
  | 'juridique_foncier'
  | 'quartiers_marche'
  | 'conseils_pro';

export interface BlogArticle {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: BlogCategory;
  coverImage: string;
  authorName: string;
  authorRole?: string;
  readTimeMinutes: number;
  status: 'published' | 'draft';
  featured?: boolean;
  tags: string[];
  relatedCommune?: string;
  publishedAt: string;
  updatedAt: string;
}

export type LegalDocumentSlug = 'conditions-utilisation' | 'confidentialite' | 'mentions-legales';

export interface LegalSection {
  id: string;
  heading: string;
  body: string;
}

export interface LegalCompanyMeta {
  companyName: string;
  legalForm: string;
  rccm: string;
  idNat: string;
  nif: string;
  headquartersAddress: string;
  publicationDirector: string;
  contactEmail: string;
  dpoEmail: string;
  supportPhone: string;
  hostingProvider: string;
}

export interface LegalDocument {
  slug: LegalDocumentSlug;
  title: string;
  subtitle: string;
  needsLegalReview: boolean;
  legalReviewNotice: string;
  effectiveDate: string;
  updatedAt: string;
  companyMeta?: LegalCompanyMeta;
  sections: LegalSection[];
}

export interface FaqItem {
  id: string;
  category: 'acheteurs_locataires' | 'proprietaires_agences' | 'paiements_plans' | 'securite_confiance' | 'conciergerie';
  question: string;
  answer: string;
}

export interface NeighborhoodStats {
  activeCount: number;
  saleCount: number;
  rentCount: number;
  avgSalePriceUsd: number | null;
  avgRentPriceUsd: number | null;
  avgPricePerSqmUsd: number | null;
  minPriceUsd: number | null;
  maxPriceUsd: number | null;
}

export interface NeighborhoodProfile {
  slug: string;
  name: string;
  commune: string;
  district: string;
  kind: 'commune' | 'quartier';
  tagline: string;
  description: string;
  highlights: string[];
  landmarks: string[];
  advisorTip: string;
  neighborSlugs: string[];
  stats: NeighborhoodStats;
}

export interface AdminConnectedDeviceItem {
  id: string;
  label: string;
  deviceType: 'mobile' | 'tablet' | 'desktop';
  browser: string;
  os: string;
  lastActiveAt: string;
  createdAt: string;
  expiresAt: string;
  isOnline: boolean;
}

export interface AdminConnectedUserSession {
  userId: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  avatar: string;
  agencyName: string | null;
  status: 'online' | 'active';
  lastActiveAt: string;
  deviceCount: number;
  primaryDevice: {
    label: string;
    deviceType: 'mobile' | 'tablet' | 'desktop';
    browser: string;
    os: string;
  };
  devices: AdminConnectedDeviceItem[];
}

export interface AdminConnectedSessionsSummary {
  connectedUsersCount: number;
  onlineNowCount: number;
  activeSessionsCount: number;
  generatedAt: string;
}

export interface AdminConnectedSessionsResponse {
  success: boolean;
  summary: AdminConnectedSessionsSummary;
  connectedUsers: AdminConnectedUserSession[];
}

// Export des types Kinimmo Trust
export * from './trust';
