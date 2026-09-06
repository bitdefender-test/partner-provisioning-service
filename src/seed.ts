import { subscriptions } from './db/collections.js';
import type { DevicePlatform, SubscriptionDoc } from './types.js';

const PLATFORMS: DevicePlatform[] = ['windows', 'macos', 'android', 'ios', 'router'];

/** Book of business for the two configured tenants, roughly as it looks after onboarding. */
const TENANTS: Array<[partnerId: string, prefix: string, plan: string, count: number]> = [
  ['northwind-broadband', 'nw', 'nw-secure-plus', 40],
  ['meridian-mobile', 'mm', 'mm-protect-5', 10],
];

export function seed(): void {
  const now = new Date('2026-01-15T09:00:00.000Z').toISOString();

  for (const [partnerId, prefix, plan, count] of TENANTS) {
    for (let i = 1; i <= count; i += 1) {
      const ref = String(i).padStart(4, '0');
      const doc: SubscriptionDoc = {
        _id: `sub_${prefix}_${ref}`,
        partnerId,
        partnerRef: `${prefix}-cust-${ref}`,
        plan,
        seats: 5,
        status: 'active',
        entitlementId: `ent_seed_${prefix}_${ref}`,
        devices: Array.from({ length: (i % 3) + 1 }, (_unused, d) => ({
          deviceId: `dev_${prefix}_${ref}_${d}`,
          platform: PLATFORMS[(i + d) % PLATFORMS.length] as DevicePlatform,
          enrolledAt: now,
        })),
        deviceEvents: [],
        createdAt: now,
        updatedAt: now,
      };
      subscriptions.insertOne(doc);
    }
  }
}
