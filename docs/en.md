# Mysa

Control your **Mysa** smart thermostats for electric baseboards and in-floor heating from Gladys. They are very common in Quebec and the rest of Canada. The integration goes through the Mysa cloud, with the same account as the mobile app.

## Supported devices

- Mysa for electric baseboard heaters: V1, V2, Lite and V3;
- Mysa for in-floor heating.

Mysa thermostats for mini-split heat pumps and for central systems are not supported yet: they are skipped.

## Installation

1. First install and set up your thermostats in the Mysa mobile app.
2. In Gladys, open **Integrations**, then the external integrations store.
3. Search for **Mysa** and click **Install**.

## Configuration

In the **Configuration** tab of the integration:

- **E-mail** and **Password**: those of your Mysa account (the mobile app). The password is never sent as is: the sign-in uses the AWS Cognito SRP protocol, like the app;
- **Refresh interval**: how often the thermostats are read, in seconds (120 by default, one minute minimum).

Save, then click **Test the connection**: the number of thermostats found is shown. Then add them from the **Discover** tab.

## What you get

For each thermostat:

- the room **temperature** and **humidity**;
- the **setpoint**, adjustable from Gladys (5 to 30 °C, in 0.5 °C steps);
- the **mode**: heating or off;
- the **heating state** (heating or idle);
- the average **heating power** in watts (except the Mysa Lite, which does not measure the current);
- the **floor temperature** on the in-floor model.

The values are read from the Mysa cloud: a change made on the thermostat or in the app shows up in Gladys at the next refresh.

## Scenes and dashboards

**Scene triggers**

- **Thermostat online / offline**: a thermostat lost its connection to the cloud, or got it back. Filter by thermostat and status; variables: thermostat name and status.
- **Setpoint changed outside Gladys**: the setpoint was changed on the thermostat, in the Mysa app or by its schedule. Variables: thermostat name, new and previous setpoint. Changes made by Gladys do not fire it.

**Scene actions**

- **Refresh the Mysa thermostats**: reads the thermostats now; returns how many there are, how many are online and how many are heating.
- **Set the Mysa setpoint**: sets the temperature of some thermostats, or of all of them when none is chosen.
- **Turn Mysa heating on or off**: switches some or all thermostats to heating or off.

**"Mysa thermostats" widget**

It shows the average temperature, the number of thermostats heating, the total power and one row per thermostat (temperature → setpoint, orange while heating, red when offline). Two buttons: **Refresh** and **Set all**, which sets every thermostat to the temperature you type.

## Limits

- An Internet connection is required: Mysa offers no local access to its thermostats.
- The Mysa cloud has no public API: the integration uses the one of the mobile app, which Mysa may change without notice.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-mysa/issues).
