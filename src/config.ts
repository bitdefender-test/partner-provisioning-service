import type { PartnerTenant } from './types.js';

export const serviceConfig = {
  port: Number(process.env.PORT ?? 8080),

  /** Internal Billing/Entitlements platform service. */
  billing: {
    baseUrl: process.env.BILLING_BASE_URL ?? 'http://entitlements.platform.svc.internal:8443',
    timeoutMs: Number(process.env.BILLING_TIMEOUT_MS ?? 2000),
    /** Local stand-in behaviour so the service runs without the platform available. */
    simulatedLatencyMs: Number(process.env.BILLING_LATENCY_MS ?? 250),
    simulatedFailureRate: Number(process.env.BILLING_FAILURE_RATE ?? 0),
  },

  bus: {
    pollIntervalMs: Number(process.env.BUS_POLL_INTERVAL_MS ?? 5),
  },
};

/**
 * Partner tenants.
 *
 * Onboarding is still a manual process: Partner Enablement raises a PR against this
 * file and we redeploy. Moving this into the tenant config service is TECH-4471.
 */
export const partnerTenants: PartnerTenant[] = [
  {
    partnerId: 'northwind-broadband',
    displayName: 'Northwind Broadband',
    apiKey: process.env.NORTHWIND_API_KEY ?? 'dev-local-northwind-key',
    webhookUrl: 'https://provisioning-events.northwind-broadband.example/v1/bitdefender',
    planCatalogue: ['nw-secure-basic', 'nw-secure-plus', 'nw-secure-family'],
  },
  {
    partnerId: 'meridian-mobile',
    displayName: 'Meridian Mobile',
    apiKey: process.env.MERIDIAN_API_KEY ?? 'dev-local-meridian-key',
    webhookUrl: 'https://hooks.meridian-mobile.example/security/provisioning',
    planCatalogue: ['mm-protect-1', 'mm-protect-5'],
  },
];

export function findTenantByApiKey(apiKey: string): PartnerTenant | undefined {
  return partnerTenants.find((tenant) => tenant.apiKey === apiKey);
}
