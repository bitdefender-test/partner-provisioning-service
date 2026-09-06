/**
 * Reproduces three situations reported against this service, so they can be watched
 * locally rather than described. Run with `npm run simulate`.
 *
 * Boots the service in-process on port 8099 with its own seed data.
 */
import { randomUUID } from 'node:crypto';
import { bootstrap, createApp, shutdown } from '../src/app.js';
import { resetStoreStats, storeStats, subscriptions } from '../src/db/collections.js';
import { inspectQueue, publish, TOPIC_DEVICE_EVENTS } from '../src/events/bus.js';

const PORT = 8099;
const BASE = `http://127.0.0.1:${PORT}`;
const PARTNER_ID = 'northwind-broadband';
const PARTNER_KEY = 'dev-local-northwind-key';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function activate(partnerRef: string, idempotencyKey: string): Promise<Response> {
  return fetch(`${BASE}/v1/partners/${PARTNER_ID}/subscriptions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-partner-key': PARTNER_KEY,
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify({ partnerRef, plan: 'nw-secure-plus', seats: 5 }),
  });
}

function deviceEvent(deviceId: string, type: string): void {
  publish(TOPIC_DEVICE_EVENTS, {
    eventId: randomUUID(),
    deviceId,
    type,
    occurredAt: new Date().toISOString(),
    detail: { agentVersion: '9.4.1', source: 'endpoint-telemetry' },
  });
}

async function scenarioPartnerRetry(): Promise<void> {
  console.log('\n=== 1. Partner activation call times out and is retried ===');
  const partnerRef = `nw-cust-${Date.now()}`;
  const idempotencyKey = randomUUID();

  const [first, second] = await Promise.all([
    activate(partnerRef, idempotencyKey),
    wait(60).then(() => activate(partnerRef, idempotencyKey)),
  ]);

  const a = (await first.json()) as Record<string, unknown>;
  const b = (await second.json()) as Record<string, unknown>;

  console.log(`partnerRef            ${partnerRef}`);
  console.log(`Idempotency-Key       ${idempotencyKey} (sent on both calls)`);
  console.log(`call 1 -> ${first.status}  ${a['subscriptionId']}  ${a['entitlementId']}`);
  console.log(`call 2 -> ${second.status}  ${b['subscriptionId']}  ${b['entitlementId']}`);
  console.log(
    `subscriptions now stored for this partnerRef: ` +
      String(subscriptions.count({ partnerId: PARTNER_ID, partnerRef })),
  );
}

async function scenarioDeviceEventVolume(): Promise<void> {
  console.log('\n=== 2. A subscriber generates device events for a while ===');
  const deviceId = 'dev_nw_0007_0';
  const batches = 20;
  const perBatch = 100;

  resetStoreStats();
  for (let batch = 0; batch < batches; batch += 1) {
    for (let i = 0; i < perBatch; i += 1) deviceEvent(deviceId, 'threat.blocked');
  }

  while (inspectQueue(TOPIC_DEVICE_EVENTS).depth > 0) await wait(20);
  await wait(50);

  const doc = subscriptions.findOne({ _id: 'sub_nw_0007' });
  const events = (doc?.deviceEvents ?? []).length;
  const bytes = JSON.stringify(doc ?? {}).length;

  console.log(`device                ${deviceId}`);
  console.log(`events applied        ${events}`);
  console.log(`subscription document ${bytes} bytes (~${(bytes / events).toFixed(0)} per event)`);
  console.log(`indexed lookups       ${storeStats.indexedLookups}`);
  console.log(`collection scans      ${storeStats.collectionScans}`);
  console.log(`documents examined    ${storeStats.documentsExamined}`);
}

async function scenarioUnknownDevice(): Promise<void> {
  console.log('\n=== 3. An event arrives for a device we have no subscription for ===');
  deviceEvent('dev_nw_9999_0', 'threat.blocked');
  for (let i = 0; i < 25; i += 1) deviceEvent('dev_nw_0008_0', 'heartbeat');

  await wait(600);

  const queue = inspectQueue(TOPIC_DEVICE_EVENTS);
  const behind = subscriptions.findOne({ _id: 'sub_nw_0008' });
  const health = await fetch(`${BASE}/health`);

  console.log(`queue depth                       ${queue.depth}`);
  console.log(`delivery attempts on head message ${queue.headAttempts}`);
  console.log(`events applied to sub_nw_0008     ${(behind?.deviceEvents ?? []).length} of 25`);
  console.log(`GET /health                       ${health.status} ${JSON.stringify(await health.json())}`);
}

const server = createApp().listen(PORT);
bootstrap();
await wait(100);

await scenarioPartnerRetry();
await scenarioDeviceEventVolume();
await scenarioUnknownDevice();

shutdown();
server.close();
