export type SubscriptionStatus = 'active' | 'lapsed' | 'cancelled';
export type DevicePlatform = 'windows' | 'macos' | 'android' | 'ios' | 'router';

/** A tenant of this service: an ISP, telco or OEM reselling our products. */
export interface PartnerTenant {
  partnerId: string;
  displayName: string;
  /** Presented as `X-Partner-Key` on every call. */
  apiKey: string;
  /** Registered by the partner during onboarding. */
  webhookUrl: string;
  planCatalogue: string[];
}

export interface DeviceRef {
  deviceId: string;
  platform: DevicePlatform;
  enrolledAt: string;
}

export interface DeviceEvent {
  eventId: string;
  deviceId: string;
  type: string;
  occurredAt: string;
  detail: Record<string, unknown>;
}

export interface SubscriptionDoc {
  _id: string;
  partnerId: string;
  /** The partner's own stable identifier for the end user. */
  partnerRef: string;
  plan: string;
  seats: number;
  status: SubscriptionStatus;
  /** Assigned by the internal Billing/Entitlements service. */
  entitlementId: string | null;
  devices: DeviceRef[];
  deviceEvents: DeviceEvent[];
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface IdempotencyDoc {
  _id: string;
  partnerId: string;
  subscriptionId: string;
  createdAt: string;
  [key: string]: unknown;
}

export interface AuditDoc {
  _id: string;
  partnerId: string;
  subscriptionId: string;
  event: string;
  recordedAt: string;
  [key: string]: unknown;
}

/** Envelope for everything on the internal bus. */
export interface BusMessage<T = unknown> {
  messageId: string;
  topic: string;
  body: T;
  enqueuedAt: string;
  attempts: number;
}

export interface SubscriptionLapsed {
  subscriptionId: string;
  partnerId: string;
  partnerRef: string;
  lapsedAt: string;
  reason: string;
}
