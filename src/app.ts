import express, { type Express } from 'express';
import { provisioningRoutes } from './api/provisioningRoutes.js';
import { startBus, stopBus } from './events/bus.js';
import { registerDeviceEventConsumer, registerLapseAuditConsumer } from './events/consumers.js';
import { seed } from './seed.js';

export function createApp(): Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'partner-provisioning', version: '1.4.0' });
  });

  app.use(provisioningRoutes);
  app.use((_req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  return app;
}

/** Registers consumers, loads local seed data and starts the bus. */
export function bootstrap(options: { withSeed?: boolean } = {}): void {
  if (options.withSeed !== false) seed();
  registerDeviceEventConsumer();
  registerLapseAuditConsumer();
  startBus();
}

export function shutdown(): void {
  stopBus();
}
