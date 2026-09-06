import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootstrap, createApp, shutdown } from '../src/app.js';
import { provisioningAudit, resetStore, subscriptions } from '../src/db/collections.js';
import { inspectQueue, publish, resetBus, TOPIC_DEVICE_EVENTS } from '../src/events/bus.js';

const PARTNER_ID = 'northwind-broadband';
const PARTNER_KEY = 'dev-local-northwind-key';

let server: Server;
let base: string;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function call(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-partner-key': PARTNER_KEY, ...init.headers },
  });
}

beforeAll(async () => {
  resetStore();
  resetBus();
  bootstrap();
  server = createApp().listen(0);
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  shutdown();
  server.close();
});

describe('provisioning API', () => {
  it('activates a subscription for a partner subscriber', async () => {
    const response = await call(`/v1/partners/${PARTNER_ID}/subscriptions`, {
      method: 'POST',
      body: JSON.stringify({ partnerRef: 'nw-cust-8001', plan: 'nw-secure-plus', seats: 5 }),
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body['status']).toBe('active');
    expect(body['partnerRef']).toBe('nw-cust-8001');
    expect(body['entitlementId']).toEqual(expect.stringContaining('ent_'));
  });

  it('returns a subscription the partner owns', async () => {
    const response = await call(`/v1/partners/${PARTNER_ID}/subscriptions/sub_nw_0001`);

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body['subscriptionId']).toBe('sub_nw_0001');
    expect(body['plan']).toBe('nw-secure-plus');
  });

  it('rejects a plan outside the partner catalogue', async () => {
    const response = await call(`/v1/partners/${PARTNER_ID}/subscriptions`, {
      method: 'POST',
      body: JSON.stringify({ partnerRef: 'nw-cust-8002', plan: 'mm-protect-5' }),
    });

    expect(response.status).toBe(400);
  });

  it('rejects an unknown partner key', async () => {
    const response = await fetch(`${base}/v1/partners/${PARTNER_ID}/subscriptions/sub_nw_0001`, {
      headers: { 'x-partner-key': 'not-a-real-key' },
    });

    expect(response.status).toBe(401);
  });

  it('cancels a subscription and records the lapse', async () => {
    const response = await call(
      `/v1/partners/${PARTNER_ID}/subscriptions/sub_nw_0002/cancel`,
      { method: 'POST' },
    );

    expect(response.status).toBe(202);
    expect(subscriptions.findOne({ _id: 'sub_nw_0002' })?.status).toBe('lapsed');

    await wait(100);
    expect(provisioningAudit.count({ subscriptionId: 'sub_nw_0002' })).toBe(1);
  });
});

describe('device event consumer', () => {
  it('attaches an event to the subscription that owns the device', async () => {
    publish(TOPIC_DEVICE_EVENTS, {
      eventId: 'evt-test-1',
      deviceId: 'dev_nw_0003_0',
      type: 'threat.blocked',
      occurredAt: new Date().toISOString(),
      detail: { agentVersion: '9.4.1' },
    });

    while (inspectQueue(TOPIC_DEVICE_EVENTS).depth > 0) await wait(10);
    await wait(20);

    const subscription = subscriptions.findOne({ _id: 'sub_nw_0003' });
    expect(subscription?.deviceEvents).toHaveLength(1);
    expect(subscription?.deviceEvents[0]?.eventId).toBe('evt-test-1');
  });
});
