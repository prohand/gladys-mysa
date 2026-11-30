// -----------------------------------------------------------------------------
// SDK handlers, registered by index.js before connect(). Kept apart from
// index.js so the tests can wire them on the SDK's fake Gladys.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { MESSAGES } from './controller.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS } from './widgets.js';

const logger = createLogger({ name: 'handlers' });

/**
 * Handler of the `test_connection` manifest action (Configuration screen):
 * sign in, read the thermostats and say what was found.
 */
export async function testConnection(controller) {
  if (!controller.client) {
    return MESSAGES.MISSING_CREDENTIALS;
  }
  // A failed sign-in blocks the loop until the config changes; the button is
  // an explicit retry.
  controller.authFailed = false;
  const thermostats = await controller.refresh({ publishDevices: true });
  const n = thermostats.length;
  return {
    en: `Connected to Mysa: ${n} thermostat(s) found.`,
    fr: `Connecté à Mysa : ${n} thermostat(s) trouvé(s).`,
    de: `Mit Mysa verbunden: ${n} Thermostat(e) gefunden.`,
    es: `Conectado a Mysa: ${n} termostato(s) encontrado(s).`,
  };
}

/**
 * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
 * @param {import('./controller.js').MysaController} controller
 */
export function registerHandlers(gladys, controller) {
  // Discovery: Gladys asks for the list of devices.
  gladys.onScanRequest(() => controller.scan());

  // The user changes a setpoint or the mode.
  gladys.onSetValue(async (device, feature, value) => {
    logger.info(`onSetValue <- ${feature.external_id} = ${value}`);
    await controller.setValue(device, feature, value);
  });

  // Manifest action: the "Test the connection" button.
  gladys.onAction('test_connection', () => testConnection(controller));

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(controller, { fields }));
  }

  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(key, (request) => widget.get(controller, request));
    gladys.onWidgetAction(key, (actionKey, params, { settings, values } = {}) =>
      widget.action(controller, { actionKey, params, settings, values }),
    );
  }

  gladys.onConfigUpdated(async (config) => {
    logger.info('onConfigUpdated -> new configuration received');
    controller.configure(config);
    await controller.start();
  });

  // (Re)connected to Gladys: read the config, then the thermostats.
  gladys.on('connected', async () => {
    try {
      controller.configure(await gladys.getConfig());
      // The status is re-sent after every reconnection.
      controller.status = null;
      await controller.start();
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
    }
  });

  gladys.on('disconnected', () => controller.stop());
}
