// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`): an overview of the Mysa thermostats.
//
// Content (core vocabulary, no HTML): three tiles (average temperature,
// thermostats heating, total heating power), one status row per thermostat
// (temperature → setpoint, colored by its state) and two buttons: refresh
// now, and set every thermostat to a temperature typed in a small form.
//
// The controller nudges the widget (requestWidgetRefresh) when a reading
// changes; the TTL is a safety net.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { OVERVIEW_WIDGET } from './controller.js';

const logger = createLogger({ name: 'widgets' });

export { OVERVIEW_WIDGET };

export const OVERVIEW_ACTIONS = { REFRESH: 'refresh', SET_ALL: 'set_all' };

const MAX_STATUS_ROWS = 10;

const TEXT = {
  NO_THERMOSTAT: {
    en: 'No Mysa thermostat yet: check the account in the integration configuration.',
    fr: 'Aucun thermostat Mysa pour l’instant : vérifiez le compte dans la configuration de l’intégration.',
    de: 'Noch kein Mysa-Thermostat: Prüfen Sie das Konto in der Konfiguration der Integration.',
    es: 'Todavía no hay termostatos Mysa: revise la cuenta en la configuración de la integración.',
  },
  AVERAGE: { en: 'Average', fr: 'Moyenne', de: 'Durchschnitt', es: 'Media' },
  HEATING: { en: 'Heating', fr: 'En chauffe', de: 'Heizt', es: 'Calentando' },
  POWER: { en: 'Power', fr: 'Puissance', de: 'Leistung', es: 'Potencia' },
  OFFLINE: { en: 'Offline', fr: 'Hors ligne', de: 'Offline', es: 'Sin conexión' },
  OFF: { en: 'Off', fr: 'Arrêt', de: 'Aus', es: 'Apagado' },
  REFRESH: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  SET_ALL: { en: 'Set all', fr: 'Tout régler', de: 'Alle einstellen', es: 'Ajustar todos' },
  TEMPERATURE: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
  REFRESHED: {
    en: 'Thermostats refreshed.',
    fr: 'Thermostats actualisés.',
    de: 'Thermostate aktualisiert.',
    es: 'Termostatos actualizados.',
  },
};

const isFahrenheit = (units) => units === 'us';
const toDisplay = (celsius, fahrenheit) => (fahrenheit ? (celsius * 9) / 5 + 32 : celsius);
const toCelsius = (value, fahrenheit) => (fahrenheit ? ((value - 32) * 5) / 9 : value);
const round1 = (value) => Math.round(value * 10) / 10;

function formatTemperature(celsius, fahrenheit) {
  return celsius === undefined ? '–' : `${round1(toDisplay(celsius, fahrenheit))}°`;
}

const isHeating = (thermostat) => thermostat.mode !== 'off' && thermostat.duty > 0;

function statusItem(thermostat, fahrenheit) {
  const label = thermostat.name.slice(0, 40);
  if (thermostat.connected === false) {
    return { label, icon: 'wifi-off', value: TEXT.OFFLINE, color: WIDGET_COLORS.DANGER };
  }
  const temperature = formatTemperature(thermostat.temperature, fahrenheit);
  if (thermostat.mode === 'off') {
    return {
      label,
      icon: 'power',
      value: {
        en: `${temperature} · ${TEXT.OFF.en}`,
        fr: `${temperature} · ${TEXT.OFF.fr}`,
        de: `${temperature} · ${TEXT.OFF.de}`,
        es: `${temperature} · ${TEXT.OFF.es}`,
      },
      color: WIDGET_COLORS.NEUTRAL,
    };
  }
  return {
    label,
    icon: 'thermometer',
    value: `${temperature} → ${formatTemperature(thermostat.setpoint, fahrenheit)}`,
    color: isHeating(thermostat) ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
  };
}

/** The widget content for the current readings. */
export function buildOverview(thermostats, { units } = {}) {
  if (thermostats.length === 0) {
    return { ttl_seconds: 300, components: [{ type: 'text', text: TEXT.NO_THERMOSTAT }] };
  }
  const fahrenheit = isFahrenheit(units);
  const temperatures = thermostats
    .filter((t) => t.connected !== false && t.temperature !== undefined)
    .map((t) => t.temperature);
  const powers = thermostats.filter((t) => t.power !== undefined).map((t) => t.power);
  const components = [
    {
      type: 'value',
      label: TEXT.AVERAGE,
      icon: 'thermometer',
      value:
        temperatures.length > 0
          ? round1(
              toDisplay(temperatures.reduce((a, b) => a + b, 0) / temperatures.length, fahrenheit),
            )
          : '–',
      unit: fahrenheit ? '°F' : '°C',
    },
    {
      type: 'value',
      label: TEXT.HEATING,
      icon: 'zap',
      value: `${thermostats.filter(isHeating).length}/${thermostats.length}`,
      color: thermostats.some(isHeating) ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (powers.length > 0) {
    components.push({
      type: 'value',
      label: TEXT.POWER,
      icon: 'activity',
      value: powers.reduce((a, b) => a + b, 0),
      unit: 'W',
    });
  }
  components.push(
    {
      type: 'status',
      items: thermostats.slice(0, MAX_STATUS_ROWS).map((t) => statusItem(t, fahrenheit)),
    },
    {
      type: 'button',
      label: TEXT.REFRESH,
      icon: 'refresh-cw',
      style: 'secondary',
      action: { key: OVERVIEW_ACTIONS.REFRESH },
    },
    {
      type: 'button',
      label: TEXT.SET_ALL,
      icon: 'sliders',
      style: 'primary',
      action: {
        key: OVERVIEW_ACTIONS.SET_ALL,
        // The handler does not know the viewer's units: say it here.
        params: { unit: fahrenheit ? 'fahrenheit' : 'celsius' },
        fields: [
          {
            key: 'temperature',
            type: 'number',
            required: true,
            min: fahrenheit ? 41 : 5,
            max: fahrenheit ? 86 : 30,
            default: fahrenheit ? 68 : 20,
            label: {
              en: `${TEXT.TEMPERATURE.en} (${fahrenheit ? '°F' : '°C'})`,
              fr: `${TEXT.TEMPERATURE.fr} (${fahrenheit ? '°F' : '°C'})`,
              de: `${TEXT.TEMPERATURE.de} (${fahrenheit ? '°F' : '°C'})`,
              es: `${TEXT.TEMPERATURE.es} (${fahrenheit ? '°F' : '°C'})`,
            },
          },
        ],
      },
    },
  );
  return { ttl_seconds: 120, components };
}

export const WIDGETS = {
  [OVERVIEW_WIDGET]: {
    async get(controller, { units }) {
      logger.debug(`onWidgetGet <- ${OVERVIEW_WIDGET}`);
      return buildOverview(controller.list(), { units });
    },

    // Resolves a toast (≤ 200 characters). The core then drops the cached
    // content and every open dashboard refetches it.
    async action(controller, { actionKey, params, values }) {
      logger.info(`onWidgetAction <- ${OVERVIEW_WIDGET}.${actionKey}`);
      if (actionKey === OVERVIEW_ACTIONS.REFRESH) {
        await controller.refresh();
        return TEXT.REFRESHED;
      }
      if (actionKey === OVERVIEW_ACTIONS.SET_ALL) {
        const typed = Number(values?.temperature);
        if (!Number.isFinite(typed)) {
          // An older core drops the form and relays the tap without values.
          throw new Error('Temperature missing: update Gladys to use this button');
        }
        const celsius = toCelsius(typed, params?.unit === 'fahrenheit');
        const ids = controller.resolveTargets([]);
        await Promise.all(ids.map((id) => controller.setSetpoint(id, celsius)));
        const shown = `${round1(typed)}°`;
        return {
          en: `${ids.length} thermostat(s) set to ${shown}.`,
          fr: `${ids.length} thermostat(s) réglé(s) à ${shown}.`,
          de: `${ids.length} Thermostat(e) auf ${shown} eingestellt.`,
          es: `${ids.length} termostato(s) ajustado(s) a ${shown}.`,
        };
      }
      // Throwing acks the action as failed: the message reaches the user.
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },
};
