# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-11-30

### Added

- First version of the Mysa integration, created from the Gladys JavaScript template.
- Sign-in to the Mysa account (e-mail and password, AWS Cognito SRP: the password never leaves the integration).
- Mysa electric baseboard (V1, V2, Lite, V3) and in-floor thermostats: temperature, humidity, setpoint, mode (heating/off), heating state, heating power and floor temperature, read from the Mysa cloud at a configurable interval.
- Setpoint and mode control from Gladys.
- Scene triggers: thermostat online/offline, setpoint changed outside Gladys.
- Scene actions: refresh the thermostats, set the setpoint, turn the heating on or off.
- "Mysa thermostats" dashboard widget, with refresh and "set all" buttons.
- "Test the connection" button in the configuration.
- Manifest and documentation in English, French, German and Spanish; cover image.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).
- The integration is declared cloud only, for Canada and the United States (requires Gladys 5.3.0).

### Removed

- Template example code: demo devices, Open-Meteo weather station, their tests and documentation.

[Unreleased]: https://github.com/prohand/gladys-mysa/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-mysa/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-mysa/releases/tag/v1.1.0
