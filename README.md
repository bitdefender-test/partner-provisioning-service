# Partner Provisioning Service

> **Note for this session.** This repository is a self-contained artifact prepared for a technical
> interview. It is not production code and contains no Bitdefender source. Everything runs locally
> with `npm install` and `npm start` — no database, no Docker, no other infrastructure. Below this
> line the README is written as the service's own documentation.

---

**Owner:** B2B2C Cloud Services (CSG)
**Runbook:** Confluence → B2B2C Cloud → Partner Provisioning
**Version:** 1.4.0

## What this service does

Partner Provisioning is the service our B2B2C partners integrate into. Partners — ISPs, telcos and
OEMs that resell our security products — call it to activate, inspect and cancel subscriptions for
their own end users.

Each partner is a **tenant** of this service. Tenants authenticate with a per-partner API key and can
only see their own subscribers. Two tenants are configured in this build: `northwind-broadband`
(a fixed-line ISP, roughly 1.8M subscribers, currently mid-rollout) and `meridian-mobile`.

The service sits between two things it does not own:

| | |
|---|---|
| **Inbound — partner to us** | The HTTP API in `src/api/`. Called by the partner's own provisioning system, usually off the back of a change in their billing platform. |
| **Internal — us to us** | The Billing/Entitlements platform service (`src/clients/billingClient.ts`), which mints and revokes the entitlement that actually grants the product; and the internal event bus (`src/events/`), which carries device lifecycle events from the endpoint platform. |

Neither of those is a third party. Both are internal platform services owned by other teams.

```
   partner provisioning system
              │  HTTPS + X-Partner-Key
              ▼
   ┌──────────────────────────┐        ┌──────────────────────────────┐
   │ Partner Provisioning     │───────▶│ Billing / Entitlements       │
   │  api/  events/  db/      │        │ (internal platform service)  │
   └──────────────────────────┘        └──────────────────────────────┘
              ▲
              │  device.events
   ┌──────────────────────────┐
   │ internal event bus       │◀─── endpoint platform
   └──────────────────────────┘
```

## Running it

```bash
npm install
npm start          # http://localhost:8080
npm test
npm run build      # typecheck only
npm run simulate   # replays three reported situations against a local instance
```

Seed data loads on boot: 40 Northwind subscriptions (`sub_nw_0001` … `sub_nw_0040`) and 10 Meridian
ones, each with one to three enrolled devices.

```bash
curl -s localhost:8080/v1/partners/northwind-broadband/subscriptions/sub_nw_0001 \
  -H 'x-partner-key: dev-local-northwind-key'
```

### Environment

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP listener |
| `BILLING_BASE_URL` | internal cluster address | Billing/Entitlements endpoint |
| `BILLING_LATENCY_MS` | `250` | Latency of the local Billing stand-in |
| `BILLING_FAILURE_RATE` | `0` | Fraction of Billing calls that fail, for exercising error paths |
| `BUS_POLL_INTERVAL_MS` | `5` | Consumer poll interval |
| `NORTHWIND_API_KEY`, `MERIDIAN_API_KEY` | dev-only values | Partner API keys; supplied from the secret store in deployed environments |

## Partner API

All routes require `X-Partner-Key`. The key must belong to the `:partnerId` in the path.

### `POST /v1/partners/:partnerId/subscriptions`

Activates a subscription for one of the partner's subscribers.

```json
{ "partnerRef": "nw-cust-0001", "plan": "nw-secure-plus", "seats": 5 }
```

`partnerRef` is the partner's own stable identifier for the end user. `plan` must be in that
partner's catalogue. `seats` defaults to 1.

**`Idempotency-Key` header — required.** Partners are asked to generate one key per activation
attempt and to send the same key on every retry of that attempt. Retrying with the same key is safe:
the original result is returned rather than a second subscription being created. Partners should
retry on timeout or 5xx.

Returns `201` with the subscription, or `200` if the request was already applied.

### `GET /v1/partners/:partnerId/subscriptions/:subscriptionId`

Returns the subscription, including enrolled devices and the device event history that partner
support uses when a subscriber calls in.

### `POST /v1/partners/:partnerId/subscriptions/:subscriptionId/cancel`

Revokes the entitlement and marks the subscription lapsed. Returns `202`.

### `GET /health`

Liveness and readiness probe for the deployment.

## Internal events

| Topic | Direction | Handled by |
|---|---|---|
| `device.events` | inbound from the endpoint platform | `src/events/consumers.ts` — attaches the event to the subscription owning the device |
| `subscription.lapsed` | published by this service | `src/events/consumers.ts` — records the lapse for the nightly reconciliation report |

Partners currently learn about a lapse from the nightly reconciliation file, or by polling the `GET`
endpoint. Several have asked for something more immediate.

## Storage

One document database, three collections. `src/db/documentStore.ts` is an in-process stand-in with
the same query and update semantics, so the service and its tests run without the managed database.
Index definitions live in `src/db/collections.ts` and mirror `ops/db/indexes.yaml`.

| Collection | Contents |
|---|---|
| `subscriptions` | One document per subscriber: plan, status, entitlement, devices, device event history |
| `idempotency_keys` | Applied activation requests, for replay detection |
| `provisioning_audit` | Lapse records for reconciliation |

## Known limitations

Carried in the backlog, none currently scheduled:

- **TECH-4471** — Tenant onboarding is a change to `src/config.ts` plus a redeploy. Should move to the
  tenant configuration service.
- **TECH-4488** — The plan catalogue is duplicated here and in the product catalogue service. They
  have drifted twice.
- **TECH-4502** — `seats` is stored but not enforced anywhere; nothing stops a subscriber enrolling
  more devices than the plan allows.
- **TECH-4519** — No published OpenAPI document. The partner integration guide is maintained by hand
  in Confluence and is already behind on the cancel response.
- **TECH-4530** — `DevicePlatform` is a hardcoded union. Adding a platform needs a release.
- **TECH-4544** — The local document store is a stand-in, not the real driver. Integration tests
  against the managed database only run in the nightly CI job.
