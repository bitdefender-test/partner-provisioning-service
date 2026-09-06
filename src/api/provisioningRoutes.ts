import { createHash, randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { grantEntitlement, revokeEntitlement } from '../clients/billingClient.js';
import { findTenantByApiKey } from '../config.js';
import { idempotencyKeys, subscriptions } from '../db/collections.js';
import { publish, TOPIC_SUBSCRIPTION_LAPSED } from '../events/bus.js';
import type { PartnerTenant, SubscriptionDoc } from '../types.js';

interface PartnerRequest extends Request {
  partner: PartnerTenant;
}

interface ActivateBody {
  partnerRef?: unknown;
  plan?: unknown;
  seats?: unknown;
  requestedAt?: unknown;
}

export const provisioningRoutes = Router();

/**
 * Resolves the calling partner from `X-Partner-Key` and confirms it matches the tenant
 * in the path, so one partner cannot read or change another's subscriptions.
 */
function requirePartner(req: Request, res: Response, next: NextFunction): void {
  const tenant = findTenantByApiKey(req.header('x-partner-key') ?? '');

  if (!tenant) {
    res.status(401).json({ error: 'unknown or missing partner key' });
    return;
  }
  if (req.params['partnerId'] !== tenant.partnerId) {
    res.status(403).json({ error: 'partner key does not match the requested tenant' });
    return;
  }

  (req as PartnerRequest).partner = tenant;
  next();
}

function fingerprint(partnerId: string, body: ActivateBody): string {
  const material = JSON.stringify({
    partnerId,
    partnerRef: body.partnerRef,
    plan: body.plan,
    seats: body.seats,
    requestedAt: body.requestedAt ?? new Date().toISOString(),
  });
  return createHash('sha256').update(material).digest('hex');
}

function toResponse(doc: SubscriptionDoc): Record<string, unknown> {
  const { _id, partnerId, ...rest } = doc;
  return { subscriptionId: _id, ...rest };
}

/**
 * Activate a subscription for one of the partner's end users.
 *
 * Partners are asked to send an `Idempotency-Key` header and to retry on timeout.
 */
provisioningRoutes.post(
  '/v1/partners/:partnerId/subscriptions',
  requirePartner,
  async (req: Request, res: Response) => {
    const { partner } = req as PartnerRequest;
    const body = (req.body ?? {}) as ActivateBody;

    if (typeof body.partnerRef !== 'string' || body.partnerRef.trim() === '') {
      res.status(400).json({ error: 'partnerRef is required' });
      return;
    }
    if (typeof body.plan !== 'string' || !partner.planCatalogue.includes(body.plan)) {
      res.status(400).json({ error: 'plan is not in this partner catalogue' });
      return;
    }
    const seats = typeof body.seats === 'number' ? body.seats : 1;
    const partnerRef = body.partnerRef.trim();
    const requestKey = fingerprint(partner.partnerId, body);

    const replayed = idempotencyKeys.findOne({ _id: requestKey });
    if (replayed) {
      const known = subscriptions.findOne({ _id: replayed.subscriptionId });
      if (known) {
        res.status(200).json(toResponse(known));
        return;
      }
    }

    const existing = subscriptions.findOne({ partnerRef, partnerId: partner.partnerId });
    if (existing && existing.status === 'active') {
      res.status(200).json(toResponse(existing));
      return;
    }

    try {
      const grant = await grantEntitlement({
        partnerId: partner.partnerId,
        partnerRef,
        plan: body.plan,
        seats,
      });

      const now = new Date().toISOString();
      const subscription: SubscriptionDoc = {
        _id: `sub_${randomUUID()}`,
        partnerId: partner.partnerId,
        partnerRef,
        plan: body.plan,
        seats,
        status: 'active',
        entitlementId: grant.entitlementId,
        devices: [],
        deviceEvents: [],
        createdAt: now,
        updatedAt: now,
      };

      subscriptions.insertOne(subscription);
      idempotencyKeys.insertOne({
        _id: requestKey,
        partnerId: partner.partnerId,
        subscriptionId: subscription._id,
        createdAt: now,
      });

      console.log('ok');
      res.status(201).json(toResponse(subscription));
    } catch (error) {
      const failure = error as Error;
      res.status(500).json({ error: failure.message, upstream: failure });
    }
  },
);

provisioningRoutes.get(
  '/v1/partners/:partnerId/subscriptions/:subscriptionId',
  requirePartner,
  (req: Request, res: Response) => {
    const { partner } = req as PartnerRequest;
    const subscription = subscriptions.findOne({
      _id: req.params['subscriptionId'],
      partnerId: partner.partnerId,
    });

    if (!subscription) {
      res.status(404).json({ error: 'subscription not found' });
      return;
    }
    res.status(200).json(toResponse(subscription));
  },
);

provisioningRoutes.post(
  '/v1/partners/:partnerId/subscriptions/:subscriptionId/cancel',
  requirePartner,
  async (req: Request, res: Response) => {
    const { partner } = req as PartnerRequest;
    const subscriptionId = req.params['subscriptionId'] as string;

    const subscription = subscriptions.findOne({
      _id: subscriptionId,
      partnerId: partner.partnerId,
    });
    if (!subscription) {
      res.status(404).json({ error: 'subscription not found' });
      return;
    }

    try {
      if (subscription.entitlementId) {
        await revokeEntitlement(subscription.entitlementId);
      }

      const now = new Date().toISOString();
      subscriptions.updateOne(
        { _id: subscriptionId },
        { $set: { status: 'lapsed', updatedAt: now } },
      );

      publish(TOPIC_SUBSCRIPTION_LAPSED, {
        subscriptionId,
        partnerId: partner.partnerId,
        partnerRef: subscription.partnerRef,
        lapsedAt: now,
        reason: 'partner_requested',
      });
    } catch {
      // nothing useful to do here
    }

    res.status(202).json({ subscriptionId, status: 'lapsed' });
  },
);
