# Mysa

Steuern Sie Ihre intelligenten **Mysa**-Thermostate für elektrische Sockelleisten- und Fußbodenheizungen aus Gladys. Sie sind in Québec und im übrigen Kanada weit verbreitet. Die Integration läuft über die Mysa-Cloud, mit demselben Konto wie die mobile App.

## Unterstützte Geräte

- Mysa für elektrische Sockelleistenheizungen: V1, V2, Lite und V3;
- Mysa für Fußbodenheizungen.

Mysa-Thermostate für Mini-Split-Wärmepumpen und für zentrale Anlagen werden noch nicht unterstützt: Sie werden übersprungen.

## Installation

1. Installieren und richten Sie Ihre Thermostate zuerst in der Mysa-App ein.
2. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
3. Suchen Sie **Mysa** und klicken Sie auf **Installieren**.

## Konfiguration

Im Tab **Konfiguration** der Integration:

- **E-Mail** und **Passwort**: die Ihres Mysa-Kontos (mobile App). Das Passwort wird nie im Klartext gesendet: Die Anmeldung nutzt wie die App das SRP-Protokoll von AWS Cognito;
- **Aktualisierungsintervall**: wie oft die Thermostate gelesen werden, in Sekunden (standardmäßig 120, mindestens eine Minute).

Speichern Sie und klicken Sie dann auf **Verbindung testen**: Die Anzahl der gefundenen Thermostate wird angezeigt. Fügen Sie sie anschließend im Tab **Entdecken** hinzu.

## Was Sie erhalten

Für jedes Thermostat:

- die **Raumtemperatur** und die **Luftfeuchtigkeit**;
- den **Sollwert**, in Gladys einstellbar (5 bis 30 °C, in Schritten von 0,5 °C);
- den **Modus**: Heizen oder Aus;
- den **Heizzustand** (heizt oder im Leerlauf);
- die durchschnittliche **Heizleistung** in Watt (außer beim Mysa Lite, der den Strom nicht misst);
- die **Bodentemperatur** beim Fußbodenmodell.

Die Werte werden aus der Mysa-Cloud gelesen: Eine Änderung am Thermostat oder in der App erscheint in Gladys bei der nächsten Aktualisierung.

## Szenen und Dashboards

**Szenen-Auslöser**

- **Thermostat online / offline**: Ein Thermostat hat die Verbindung zur Cloud verloren oder wiederhergestellt. Filter nach Thermostat und Status; Variablen: Name des Thermostats und Status.
- **Sollwert außerhalb von Gladys geändert**: Der Sollwert wurde am Thermostat, in der Mysa-App oder durch den Zeitplan geändert. Variablen: Name des Thermostats, neuer und vorheriger Sollwert. Änderungen durch Gladys lösen ihn nicht aus.

**Szenen-Aktionen**

- **Mysa-Thermostate aktualisieren**: liest die Thermostate sofort; gibt ihre Anzahl zurück, wie viele online sind und wie viele heizen.
- **Mysa-Sollwert einstellen**: stellt die Temperatur einiger Thermostate ein, oder aller, wenn keines gewählt ist.
- **Mysa-Heizung ein- oder ausschalten**: schaltet einige oder alle Thermostate auf Heizen oder Aus.

**Widget „Mysa-Thermostate“**

Es zeigt die Durchschnittstemperatur, die Anzahl der heizenden Thermostate, die Gesamtleistung und eine Zeile pro Thermostat (Temperatur → Sollwert, orange beim Heizen, rot wenn offline). Zwei Schaltflächen: **Aktualisieren** und **Alle einstellen**, die alle Thermostate auf die eingegebene Temperatur stellt.

## Grenzen

- Eine Internetverbindung ist nötig: Mysa bietet keinen lokalen Zugriff auf seine Thermostate.
- Die Mysa-Cloud hat keine öffentliche API: Die Integration nutzt die der mobilen App, die Mysa ohne Vorankündigung ändern kann.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-mysa/issues).
