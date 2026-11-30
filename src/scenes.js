// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`), registered by index.js with
// `gladys.onSceneAction(key, ...)`.
//
//   - refresh_thermostats: read every thermostat now;
//   - set_temperature:     set the setpoint of some or all thermostats;
//   - set_heating:         turn the heating of some or all thermostats on/off.
//
// `fields` arrive RESOLVED (scene variables substituted, defaults applied);
// a `"source": "devices"` field holds the chosen device external_ids. The
// handlers return the declared `outputs`. Throwing fails this action only.
//
// Scene TRIGGERS are fired by the controller on each reading (see
// src/controller.js), never as a consequence of these actions.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

/** Run `apply` on every target; resolves how many succeeded. */
async function forEachTarget(controller, devices, apply) {
  const ids = controller.resolveTargets(devices);
  const results = await Promise.allSettled(ids.map((id) => apply(id)));
  const failed = results.filter((result) => result.status === 'rejected');
  for (const { reason } of failed) {
    logger.warn(`Scene action failed on a thermostat: ${reason.message}`);
  }
  if (ids.length > 0 && failed.length === ids.length) {
    throw failed[0].reason;
  }
  return ids.length - failed.length;
}

export const SCENE_ACTIONS = {
  async refresh_thermostats(controller) {
    const thermostats = await controller.refresh();
    return {
      thermostats: thermostats.length,
      online: thermostats.filter((thermostat) => thermostat.connected !== false).length,
      heating: thermostats.filter((thermostat) => thermostat.duty > 0 && thermostat.mode !== 'off')
        .length,
    };
  },

  async set_temperature(controller, { fields }) {
    const temperature = Number(fields.temperature);
    if (!Number.isFinite(temperature)) {
      throw new Error(`Invalid temperature: ${fields.temperature}`);
    }
    const updated = await forEachTarget(controller, fields.devices, (id) =>
      controller.setSetpoint(id, temperature),
    );
    return { updated };
  },

  async set_heating(controller, { fields }) {
    const heat = fields.mode !== 'off';
    const updated = await forEachTarget(controller, fields.devices, (id) =>
      controller.setHeating(id, heat),
    );
    return { updated };
  },
};
