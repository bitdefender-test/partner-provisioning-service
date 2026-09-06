import { randomUUID } from 'node:crypto';
import { serviceConfig } from '../config.js';

/**
 * Client for the internal Billing/Entitlements platform service.
 *
 * The real client speaks HTTP to `serviceConfig.billing.baseUrl` behind mTLS. This build
 * ships a local stand-in so provisioning runs without the platform being reachable;
 * `BILLING_LATENCY_MS` and `BILLING_FAILURE_RATE` shape its behaviour.
 */

export class BillingServiceError extends Error {
  constructor(
    message: string,
    readonly upstreamStatus: number,
    readonly upstreamCode: string,
    readonly endpoint: string,
  ) {
    super(message);
    this.name = 'BillingServiceError';
  }
}

export interface EntitlementGrant {
  entitlementId: string;
  plan: string;
  seats: number;
}

async function callBilling(method: string, path: string, code: string, context = ''): Promise<void> {
  const { baseUrl, simulatedLatencyMs, simulatedFailureRate } = serviceConfig.billing;
  const endpoint = `${baseUrl}${path}`;

  await new Promise((resolve) => setTimeout(resolve, simulatedLatencyMs));

  if (Math.random() < simulatedFailureRate) {
    throw new BillingServiceError(`${method} ${endpoint} failed${context}`, 502, code, endpoint);
  }
}

export async function grantEntitlement(input: {
  partnerId: string;
  partnerRef: string;
  plan: string;
  seats: number;
}): Promise<EntitlementGrant> {
  await callBilling(
    'POST',
    '/internal/v2/entitlements',
    'ENT_GRANT_UPSTREAM_UNAVAILABLE',
    ` for tenant=${input.partnerId} ref=${input.partnerRef}`,
  );
  return { entitlementId: `ent_${randomUUID()}`, plan: input.plan, seats: input.seats };
}

export async function revokeEntitlement(entitlementId: string): Promise<void> {
  await callBilling(
    'DELETE',
    `/internal/v2/entitlements/${entitlementId}`,
    'ENT_REVOKE_UPSTREAM_UNAVAILABLE',
  );
}
