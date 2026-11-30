# Mysa

Pilotez depuis Gladys vos thermostats intelligents **Mysa** pour plinthes électriques et planchers chauffants, très répandus au Québec et au Canada. L’intégration passe par le cloud Mysa, avec le même compte que l’application mobile.

## Appareils pris en charge

- Mysa pour plinthes électriques : V1, V2, Lite et V3 ;
- Mysa pour plancher chauffant.

Les thermostats Mysa pour thermopompes murales (mini-split) et pour systèmes centraux ne sont pas encore gérés : ils sont ignorés.

## Installation

1. Installez et configurez d’abord vos thermostats dans l’application mobile Mysa.
2. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
3. Cherchez **Mysa** et cliquez sur **Installer**.

## Configuration

Dans l’onglet **Configuration** de l’intégration :

- **E-mail** et **Mot de passe** : ceux de votre compte Mysa (l’application mobile). Le mot de passe n’est jamais envoyé tel quel : la connexion utilise le protocole SRP d’AWS Cognito, comme l’application ;
- **Intervalle de rafraîchissement** : fréquence de lecture des thermostats, en secondes (120 par défaut, une minute minimum).

Enregistrez, puis cliquez sur **Tester la connexion** : le nombre de thermostats trouvés s’affiche. Ajoutez-les ensuite depuis l’onglet **Découverte**.

## Ce que vous obtenez

Pour chaque thermostat :

- la **température** de la pièce et l’**humidité** ;
- la **consigne**, réglable depuis Gladys (de 5 à 30 °C, par pas de 0,5 °C) ;
- le **mode** : chauffage ou arrêt ;
- l’**état de chauffe** (en chauffe ou au repos) ;
- la **puissance de chauffe** moyenne en watts (sauf Mysa Lite, qui ne mesure pas le courant) ;
- la **température du plancher** pour le modèle plancher chauffant.

Les valeurs sont lues dans le cloud Mysa : un changement fait sur le thermostat ou dans l’application apparaît dans Gladys au rafraîchissement suivant.

## Scènes et tableaux de bord

**Déclencheurs de scène**

- **Thermostat en ligne / hors ligne** : un thermostat a perdu sa connexion au cloud, ou l’a retrouvée. Filtrez par thermostat et par état ; variables : nom du thermostat et état.
- **Consigne changée hors de Gladys** : la consigne a été changée sur le thermostat, dans l’application Mysa ou par sa programmation. Variables : nom du thermostat, nouvelle et ancienne consigne. Les changements faits par Gladys ne le déclenchent pas.

**Actions de scène**

- **Actualiser les thermostats Mysa** : lit tout de suite les thermostats ; renvoie leur nombre, combien sont en ligne et combien chauffent.
- **Régler la consigne Mysa** : règle la température de certains thermostats, ou de tous si vous n’en choisissez aucun.
- **Allumer ou couper le chauffage Mysa** : passe certains ou tous les thermostats en chauffage ou à l’arrêt.

**Widget « Thermostats Mysa »**

Il affiche la température moyenne, le nombre de thermostats en chauffe, la puissance totale et une ligne par thermostat (température → consigne, en orange quand il chauffe, en rouge hors ligne). Deux boutons : **Actualiser** et **Tout régler**, qui règle tous les thermostats à la température saisie.

## Limites

- Il faut une connexion Internet : Mysa n’offre pas d’accès local à ses thermostats.
- Le cloud Mysa n’a pas d’API publique : l’intégration utilise celle de l’application mobile, que Mysa peut modifier sans préavis.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-mysa/issues).
