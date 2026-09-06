import type { AuditDoc, IdempotencyDoc, SubscriptionDoc } from '../types.js';
import { Collection, type StoreStats } from './documentStore.js';

export const storeStats: StoreStats = {
  indexedLookups: 0,
  collectionScans: 0,
  documentsExamined: 0,
};

/**
 * Collections and their declared indexes.
 *
 * These mirror `ops/db/indexes.yaml`, which the migration job applies on deploy.
 * Keep the two in sync — the migration job is the source of truth in production,
 * this list is what local runs and tests get.
 *
 *   subscriptions        _id, partnerRef
 *   idempotency_keys     _id
 *   provisioning_audit   _id, subscriptionId
 */
export const subscriptions = new Collection<SubscriptionDoc>(
  'subscriptions',
  ['partnerRef'],
  storeStats,
);

export const idempotencyKeys = new Collection<IdempotencyDoc>(
  'idempotency_keys',
  [],
  storeStats,
);

export const provisioningAudit = new Collection<AuditDoc>(
  'provisioning_audit',
  ['subscriptionId'],
  storeStats,
);

export function resetStoreStats(): void {
  storeStats.indexedLookups = 0;
  storeStats.collectionScans = 0;
  storeStats.documentsExamined = 0;
}

export function resetStore(): void {
  subscriptions.drop();
  idempotencyKeys.drop();
  provisioningAudit.drop();
  resetStoreStats();
}
