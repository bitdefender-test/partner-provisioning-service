import { randomUUID } from 'node:crypto';
import { serviceConfig } from '../config.js';
import type { BusMessage } from '../types.js';

/**
 * Internal event bus.
 *
 * In production this is the managed queue; here it is an in-process stand-in with the
 * same shape, so the service runs end to end without infrastructure. One handler per
 * topic, messages delivered in publish order.
 */

export const TOPIC_DEVICE_EVENTS = 'device.events';
export const TOPIC_SUBSCRIPTION_LAPSED = 'subscription.lapsed';

/** Messages taken from a topic per poll. */
const MAX_BATCH = 50;

type Handler = (message: BusMessage) => Promise<void> | void;

const queues = new Map<string, BusMessage[]>();
const handlers = new Map<string, Handler>();

let ticker: NodeJS.Timeout | null = null;
let draining = false;

function queueFor(topic: string): BusMessage[] {
  let queue = queues.get(topic);
  if (!queue) {
    queue = [];
    queues.set(topic, queue);
  }
  return queue;
}

export function publish(topic: string, body: unknown): string {
  const message: BusMessage = {
    messageId: randomUUID(),
    topic,
    body,
    enqueuedAt: new Date().toISOString(),
    attempts: 0,
  };
  queueFor(topic).push(message);
  return message.messageId;
}

export function subscribe(topic: string, handler: Handler): void {
  handlers.set(topic, handler);
  queueFor(topic);
}

async function drain(): Promise<void> {
  for (const [topic, queue] of queues) {
    const handler = handlers.get(topic);
    if (!handler) continue;

    for (let processed = 0; processed < MAX_BATCH; processed += 1) {
      const message = queue[0];
      if (!message) break;

      message.attempts += 1;
      try {
        await handler(message);
        queue.shift();
      } catch (error) {
        console.log('handler failed for', topic, (error as Error).message);
        break;
      }
    }
  }
}

export function startBus(): void {
  if (ticker) return;
  ticker = setInterval(() => {
    if (draining) return;
    draining = true;
    void drain().finally(() => {
      draining = false;
    });
  }, serviceConfig.bus.pollIntervalMs);
}

export function stopBus(): void {
  if (!ticker) return;
  clearInterval(ticker);
  ticker = null;
}

/** Test hook used by scripts/simulate.ts and the test suite. */
export function inspectQueue(topic: string): { depth: number; headAttempts: number } {
  const queue = queueFor(topic);
  return { depth: queue.length, headAttempts: queue[0]?.attempts ?? 0 };
}

/** Test hook. Drops every queued message and every registered handler. */
export function resetBus(): void {
  stopBus();
  queues.clear();
  handlers.clear();
}
