// -----------------------------------------------------------------------------
// The integration's runtime: one Mysa account, its thermostats, the refresh
// loop and the events.
//
// A single cloud call reads every thermostat, so the integration drives the
// refresh with its own timer (`poll_frequency` of the config) instead of one
// Gladys poll per device. Each refresh:
//   1. publishes the devices when the list changed (new thermostat, rename);
//   2. publishes the states that changed (publishChangedStates);
//   3. fires the scene triggers: a thermostat went offline or came back, a
//      setpoint was changed outside Gladys (buttons, Mysa app, schedule);
//   4. nudges the dashboard widget when something moved.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { MysaAuth, MysaAuthError } from './mysa/auth.js';
import { MysaClient, roundSetpoint } from './mysa/client.js';
import { hasCredentials, normalizeConfig } from './config.js';
import { buildAllStates, buildDiscoveredDevices, commandFor } from './devices/index.js';
import { thermostatIds } from './devices/thermostat.js';

const logger = createLogger({ name: 'mysa' });

// Scene trigger keys, as declared in the manifest `scene_triggers` field.
export const TRIGGERS = {
  CONNECTION_CHANGED: 'connection_changed',
  SETPOINT_CHANGED: 'setpoint_changed',
};

// Widget key (manifest `widgets`), nudged when the readings move.
export const OVERVIEW_WIDGET = 'thermostats';

// Re-send an unchanged value this often, so a stable temperature stays dated.
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;
// After a command, read the thermostats again to confirm what they applied.
const CONFIRM_DELAY_MS = 10_000;
// A setpoint read back within this delay of a Gladys command is its echo.
const COMMAND_ECHO_MS = 10 * 60 * 1000;

export const MESSAGES = {
  MISSING_CREDENTIALS: {
    en: 'Enter the e-mail and password of your Mysa account.',
    fr: 'Saisissez l’e-mail et le mot de passe de votre compte Mysa.',
    de: 'Geben Sie die E-Mail-Adresse und das Passwort Ihres Mysa-Kontos ein.',
    es: 'Introduzca el correo electrónico y la contraseña de su cuenta Mysa.',
  },
  INVALID_CREDENTIALS: {
    en: 'Mysa refused the e-mail or the password.',
    fr: 'Mysa a refusé l’e-mail ou le mot de passe.',
    de: 'Mysa hat die E-Mail-Adresse oder das Passwort abgelehnt.',
    es: 'Mysa rechazó el correo electrónico o la contraseña.',
  },
  CLOUD_UNREACHABLE: {
    en: 'The Mysa cloud cannot be reached, retrying.',
    fr: 'Le cloud Mysa est injoignable, nouvel essai en cours.',
    de: 'Die Mysa-Cloud ist nicht erreichbar, neuer Versuch läuft.',
    es: 'No se puede acceder a la nube de Mysa, reintentando.',
  },
};

export class MysaController {
  /**
   * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
   * @param {{ fetch?: typeof fetch, confirmDelayMs?: number, now?: () => number }} [options]
   */
  constructor(gladys, { fetch = globalThis.fetch, confirmDelayMs = CONFIRM_DELAY_MS, now } = {}) {
    this.gladys = gladys;
    this.fetchImpl = fetch;
    this.confirmDelayMs = confirmDelayMs;
    this.now = now ?? Date.now;
    this.config = normalizeConfig();
    this.client = null;
    this.thermostats = new Map();
    this.publishedDevicesKey = null;
    this.commands = new Map();
    this.timer = null;
    this.confirmTimer = null;
    this.refreshing = null;
    this.authFailed = false;
    this.status = null;
    this.lastRefreshAt = null;
  }

  /** Apply a (new) configuration. A changed account signs in again. */
  configure(rawConfig) {
    const config = normalizeConfig(rawConfig);
    const accountChanged =
      config.email !== this.config.email || config.password !== this.config.password;
    this.config = config;
    if (accountChanged || !this.client) {
      this.client = hasCredentials(config)
        ? new MysaClient({
            auth: new MysaAuth({
              email: config.email,
              password: config.password,
              fetch: this.fetchImpl,
            }),
            fetch: this.fetchImpl,
          })
        : null;
      this.authFailed = false;
    }
  }

  /** First refresh, then the refresh loop. Never throws: the status says it. */
  async start() {
    this.stop();
    if (!this.client) {
      await this.setStatus(false, MESSAGES.MISSING_CREDENTIALS);
      return;
    }
    await this.refresh({ publishDevices: true }).catch(() => {});
    this.timer = setInterval(() => {
      this.refresh().catch(() => {});
    }, this.config.poll_frequency * 1000);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.confirmTimer);
    this.timer = null;
    this.confirmTimer = null;
  }

  /**
   * Read every thermostat and publish what changed. Concurrent calls share the
   * same read. Rejects when the cloud could not be read.
   */
  refresh({ publishDevices = false } = {}) {
    if (!this.client) {
      return Promise.reject(new MysaAuthError('No Mysa account configured', 'MissingCredentials'));
    }
    if (this.authFailed) {
      // Do not hammer Cognito with a refused password: wait for a new config.
      return Promise.reject(new MysaAuthError('Mysa refused the account', 'Refused'));
    }
    this.refreshing ??= this.doRefresh(publishDevices).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  async doRefresh(publishDevices) {
    let thermostats;
    try {
      thermostats = await this.client.getThermostats();
    } catch (err) {
      if (err instanceof MysaAuthError) {
        this.authFailed = true;
        logger.error(`Mysa sign-in refused: ${err.code}`);
        await this.setStatus(false, MESSAGES.INVALID_CREDENTIALS);
      } else {
        logger.warn(`Mysa cloud read failed: ${err.message}`);
        await this.setStatus(false, MESSAGES.CLOUD_UNREACHABLE);
      }
      throw err;
    }
    if (this.client.skippedModels.length > 0 && this.lastRefreshAt === null) {
      logger.info(`Skipped Mysa devices (not heating thermostats): ${this.client.skippedModels}`);
    }

    const previous = this.thermostats;
    this.thermostats = new Map(thermostats.map((thermostat) => [thermostat.id, thermostat]));
    this.lastRefreshAt = new Date(this.now()).toISOString();

    const devicesKey = JSON.stringify(
      thermostats.map((t) => [t.id, t.name, t.model, t.minSetpoint, t.maxSetpoint]),
    );
    if (publishDevices || devicesKey !== this.publishedDevicesKey) {
      await this.gladys.publishDiscoveredDevices(buildDiscoveredDevices(this.gladys, thermostats));
      this.publishedDevicesKey = devicesKey;
    }
    const { count } = await this.gladys.publishChangedStates(
      buildAllStates(this.gladys, thermostats),
      { heartbeat: STATE_HEARTBEAT_MS },
    );
    await this.setStatus(true);
    const events = this.detectEvents(previous, thermostats);
    for (const { key, data } of events) {
      await this.gladys.publishSceneEvent(key, data).catch((err) => {
        logger.warn(`Scene event ${key} refused: ${err.message}`);
      });
    }
    if (count > 0 || events.length > 0) {
      this.gladys.requestWidgetRefresh(OVERVIEW_WIDGET);
    }
    return thermostats;
  }

  /** Scene events between two readings (none on the first one). */
  detectEvents(previous, thermostats) {
    const events = [];
    for (const current of thermostats) {
      const before = previous.get(current.id);
      if (!before) {
        continue;
      }
      const device = thermostatIds(this.gladys, current.id).device;
      if (
        before.connected !== undefined &&
        current.connected !== undefined &&
        before.connected !== current.connected
      ) {
        events.push({
          key: TRIGGERS.CONNECTION_CHANGED,
          data: {
            device,
            status: current.connected ? 'online' : 'offline',
            device_name: current.name,
          },
        });
      }
      if (
        before.setpoint !== undefined &&
        current.setpoint !== undefined &&
        before.setpoint !== current.setpoint &&
        !this.isCommandEcho(current.id, current.setpoint)
      ) {
        events.push({
          key: TRIGGERS.SETPOINT_CHANGED,
          data: {
            device,
            setpoint: current.setpoint,
            previous_setpoint: before.setpoint,
            device_name: current.name,
          },
        });
      }
    }
    return events;
  }

  // A change Gladys asked for must not fire the trigger: a scene bound to it
  // would loop through the integration.
  isCommandEcho(id, setpoint) {
    const command = this.commands.get(id);
    return (
      command !== undefined &&
      command.setpoint === setpoint &&
      this.now() - command.at < COMMAND_ECHO_MS
    );
  }

  async setStatus(connected, message) {
    const key = `${connected}:${message?.en ?? ''}`;
    if (key === this.status) {
      return;
    }
    this.status = key;
    await this.gladys.setConnectionStatus(connected, message).catch(() => {});
  }

  /** Discovery requested from Gladys. */
  async scan() {
    await this.refresh({ publishDevices: true });
  }

  /** A Gladys command on a feature (onSetValue). */
  async setValue(device, feature, value) {
    const command = commandFor(this.gladys, device, feature, value);
    if (command.setpoint !== undefined) {
      await this.setSetpoint(command.id, command.setpoint);
    } else {
      await this.setHeating(command.id, command.heat);
    }
  }

  thermostatOrThrow(id) {
    const thermostat = this.thermostats.get(id);
    if (!thermostat) {
      throw new Error(`Unknown Mysa thermostat ${id}`);
    }
    return thermostat;
  }

  async setSetpoint(id, value) {
    const thermostat = this.thermostatOrThrow(id);
    const setpoint = roundSetpoint(
      Math.min(thermostat.maxSetpoint, Math.max(thermostat.minSetpoint, value)),
    );
    if (!this.client) {
      throw new Error('No Mysa account configured');
    }
    await this.client.setSetpoint(id, setpoint);
    this.commands.set(id, { setpoint, at: this.now() });
    // Optimistic: the cloud accepted it; the next reading confirms it.
    this.thermostats.set(id, { ...thermostat, setpoint });
    await this.publishThermostat(id);
    this.scheduleConfirm();
    return setpoint;
  }

  async setHeating(id, heat) {
    const thermostat = this.thermostatOrThrow(id);
    if (!this.client) {
      throw new Error('No Mysa account configured');
    }
    await this.client.setMode(id, heat);
    this.thermostats.set(id, { ...thermostat, mode: heat ? 'heat' : 'off' });
    await this.publishThermostat(id);
    this.scheduleConfirm();
  }

  async publishThermostat(id) {
    await this.gladys.publishChangedStates(buildAllStates(this.gladys, [this.thermostats.get(id)]));
    this.gladys.requestWidgetRefresh(OVERVIEW_WIDGET);
  }

  scheduleConfirm() {
    clearTimeout(this.confirmTimer);
    this.confirmTimer = setTimeout(() => {
      this.confirmTimer = null;
      this.refresh().catch(() => {});
    }, this.confirmDelayMs);
    this.confirmTimer.unref?.();
  }

  /**
   * The Mysa ids targeted by a scene or widget field: the chosen Gladys
   * devices (one external_id or a list), or every thermostat when empty.
   */
  resolveTargets(deviceField) {
    const chosen = [deviceField]
      .flat()
      .filter((value) => typeof value === 'string' && value !== '');
    if (chosen.length === 0) {
      return [...this.thermostats.keys()];
    }
    return chosen.map((externalId) => {
      const id = [...this.thermostats.keys()].find(
        (candidate) => thermostatIds(this.gladys, candidate).device === externalId,
      );
      if (!id) {
        throw new Error(`Unknown Mysa thermostat ${externalId}`);
      }
      return id;
    });
  }

  /** The thermostats in the order of the Mysa account, for the widget. */
  list() {
    return [...this.thermostats.values()];
  }
}
