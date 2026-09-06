import { provisioningAudit, subscriptions } from '../db/collections.js';
import type { BusMessage, DeviceEvent, SubscriptionLapsed } from '../types.js';
import { subscribe, TOPIC_DEVICE_EVENTS, TOPIC_SUBSCRIPTION_LAPSED } from './bus.js';

/**
 * Device lifecycle events from the endpoint platform: enrolment, heartbeats, threat
 * detections, uninstalls. Each one is attached to the subscription that owns the device
 * so partner support can see a device's history when a subscriber calls in.
 */
export function registerDeviceEventConsumer(): void {
  subscribe(TOPIC_DEVICE_EVENTS, (message: BusMessage) => {
    const event = message.body as DeviceEvent;

    const subscription = subscriptions.findOne({ 'devices.deviceId': event.deviceId });
    if (!subscription) {
      throw new Error(`no subscription owns device ${event.deviceId}`);
    }

    subscriptions.updateOne(
      { _id: subscription._id },
      {
        $push: { deviceEvents: event },
        $set: { updatedAt: new Date().toISOString() },
      },
    );
  });
}

/**
 * Records lapses for the nightly reconciliation report.
 *
 * Partners find out that a subscription lapsed either from that report or by polling
 * GET /v1/partners/:partnerId/subscriptions/:subscriptionId. Several have asked for
 * something more immediate; nothing is built yet.
 */
export function registerLapseAuditConsumer(): void {
  subscribe(TOPIC_SUBSCRIPTION_LAPSED, (message: BusMessage) => {
    const lapse = message.body as SubscriptionLapsed;

    try {
      provisioningAudit.insertOne({
        _id: `audit-${message.messageId}`,
        partnerId: lapse.partnerId,
        subscriptionId: lapse.subscriptionId,
        event: TOPIC_SUBSCRIPTION_LAPSED,
        recordedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.log('audit write failed', error);
    }
  });
}
