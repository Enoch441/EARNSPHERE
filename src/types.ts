export type UserRole = 'member' | 'business' | 'admin' | 'owner';

export interface CountryConfig {
  code: string;
  name: string;
  default_currency: string;
  is_enabled: number;
  payout_supported: number;
  payout_methods: string[];
  compliance_notes: string;
  restricted_reason: string;
}

export interface CurrencyConfig {
  code: string;
  name: string;
  symbol: string;
  minor_unit_decimals: number;
  is_enabled: number;
  min_withdrawal_minor: number;
  max_withdrawal_minor: number;
}

export interface TaskCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  is_active: number;
}

export interface SubscriptionPlan {
  id: string;
  slug: string;
  name: string;
  price_minor: number;
  currency_code: string;
  billing_period: string;
  max_active_campaigns: number;
  features: string[];
  priority_support: number;
}

export interface BootstrapData {
  countries: CountryConfig[];
  currencies: CurrencyConfig[];
  categories: TaskCategory[];
  subscriptionPlans: SubscriptionPlan[];
  detectedCountry: string;
  settings: {
    platformCommissionPct: number;
    featuredCampaignFeeMinor: number;
    featuredCampaignCurrency: string;
    featuredCampaignDays: number;
    referralEnabled: boolean;
    referralRewardMinor: number;
    referralCurrency: string;
    sandboxPaymentsEnabled: boolean;
    announcementBanner: string;
    homepageHeroSubcopy: string;
  };
  liveStats: {
    registeredMembers: number;
    verifiedBusinesses: number;
    liveActiveTasks: number;
    demoActiveTasks: number;
    approvedCompletions: number;
    enabledCountries: number;
  };
}

export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  status: string;
  role: UserRole;
  adminPermissions: string[];
  fullName: string;
  countryCode: string;
  preferredCurrency: string;
  bio: string;
  referralCode: string;
  notificationPrefs: Record<string, boolean>;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface WalletRecord {
  id: string;
  user_id: string;
  currency_code: string;
  available_balance_minor: number;
  pending_balance_minor: number;
  total_earned_minor: number;
  total_withdrawn_minor: number;
  updated_at: string;
}

export interface MeResponse {
  user: AuthUser;
  wallet: WalletRecord | null;
  business: Record<string, any> | null;
  unreadNotifications: number;
}

export interface PublicTask {
  id: string;
  title: string;
  description: string;
  category_slug: string;
  category_name: string;
  eligibleCountries: string[];
  eligibility_rules: string;
  estimated_minutes: number;
  currency_code: string;
  reward_minor: number;
  total_slots: number;
  remaining_slots: number;
  closes_at: string | null;
  status: string;
  isFeatured: boolean;
  isDemoData: boolean;
  business_name: string;
  verification_status: string;
}
