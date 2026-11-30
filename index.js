// -----------------------------------------------------------------------------
// Entry point of the Mysa integration for Gladys.
//
// SDK wiring only: the Mysa logic lives in src/ (controller.js for the
// runtime, mysa/ for the cloud API, devices/ for the Gladys payloads). This
// file instantiates the SDK, registers the handlers BEFORE connect(), then
// connects.
//
// Environment variables provided by the Gladys supervisor to the container
// (read by the SDK): GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN,
// GLADYS_INTEGRATION_SELECTOR.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { MysaController } from './src/controller.js';
import { registerHandlers } from './src/handlers.js';

const gladys = new GladysIntegration();
const controller = new MysaController(gladys);

registerHandlers(gladys, controller);

// The SDK stops cleanly and exits with code 0 when the supervisor stops the
// container (SIGTERM/SIGINT).
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  controller.stop();
});

logger.info('Starting the Mysa integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
