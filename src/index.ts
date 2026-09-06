import { bootstrap, createApp } from './app.js';
import { serviceConfig } from './config.js';

bootstrap();

createApp().listen(serviceConfig.port, () => {
  console.log('partner-provisioning up on ' + serviceConfig.port);
});
