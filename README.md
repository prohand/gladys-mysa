# Mysa

Mysa smart thermostats for electric baseboards and in-floor heating in [Gladys Assistant](https://gladysassistant.com), through the Mysa cloud: temperature, humidity, setpoint, heating mode, heating state and power, scene triggers and actions, and a dashboard widget.

_Thermostats Mysa pour plinthes électriques et planchers chauffants dans Gladys, via le cloud Mysa._

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Not affiliated with Mysa Smart Thermostats Inc. The Mysa cloud has no public API: this integration uses the one of the Mysa mobile app.

## Install

From Gladys: **Integrations** → external integrations store → **Mysa** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-mysa · Open in a codespace: https://codespaces.new/prohand/gladys-mysa

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-mysa:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
