# Mysa

Controle desde Gladys sus termostatos inteligentes **Mysa** para zócalos eléctricos y suelo radiante, muy comunes en Quebec y en el resto de Canadá. La integración pasa por la nube de Mysa, con la misma cuenta que la aplicación móvil.

## Dispositivos compatibles

- Mysa para zócalos eléctricos: V1, V2, Lite y V3;
- Mysa para suelo radiante.

Los termostatos Mysa para bombas de calor mini-split y para sistemas centrales todavía no son compatibles: se omiten.

## Instalación

1. Primero instale y configure sus termostatos en la aplicación móvil Mysa.
2. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
3. Busque **Mysa** y haga clic en **Instalar**.

## Configuración

En la pestaña **Configuración** de la integración:

- **Correo electrónico** y **Contraseña**: los de su cuenta Mysa (la aplicación móvil). La contraseña nunca se envía tal cual: el inicio de sesión usa el protocolo SRP de AWS Cognito, como la aplicación;
- **Intervalo de actualización**: frecuencia de lectura de los termostatos, en segundos (120 por defecto, un minuto como mínimo).

Guarde y haga clic en **Probar la conexión**: se muestra el número de termostatos encontrados. Después añádalos desde la pestaña **Descubrimiento**.

## Lo que obtiene

Para cada termostato:

- la **temperatura** de la habitación y la **humedad**;
- la **consigna**, ajustable desde Gladys (de 5 a 30 °C, en pasos de 0,5 °C);
- el **modo**: calefacción o apagado;
- el **estado de calefacción** (calentando o en reposo);
- la **potencia de calefacción** media en vatios (salvo el Mysa Lite, que no mide la corriente);
- la **temperatura del suelo** en el modelo de suelo radiante.

Los valores se leen en la nube de Mysa: un cambio hecho en el termostato o en la aplicación aparece en Gladys en la siguiente actualización.

## Escenas y paneles

**Disparadores de escena**

- **Termostato conectado / desconectado**: un termostato perdió su conexión con la nube, o la recuperó. Filtre por termostato y estado; variables: nombre del termostato y estado.
- **Consigna cambiada fuera de Gladys**: la consigna se cambió en el termostato, en la app Mysa o por su programación. Variables: nombre del termostato, consigna nueva y anterior. Los cambios hechos por Gladys no lo disparan.

**Acciones de escena**

- **Actualizar los termostatos Mysa**: lee los termostatos ahora; devuelve cuántos hay, cuántos están conectados y cuántos calientan.
- **Ajustar la consigna Mysa**: ajusta la temperatura de algunos termostatos, o de todos si no elige ninguno.
- **Encender o apagar la calefacción Mysa**: pone algunos o todos los termostatos en calefacción o apagados.

**Widget «Termostatos Mysa»**

Muestra la temperatura media, el número de termostatos calentando, la potencia total y una fila por termostato (temperatura → consigna, en naranja cuando calienta, en rojo sin conexión). Dos botones: **Actualizar** y **Ajustar todos**, que pone todos los termostatos a la temperatura introducida.

## Límites

- Se necesita conexión a Internet: Mysa no ofrece acceso local a sus termostatos.
- La nube de Mysa no tiene API pública: la integración usa la de la aplicación móvil, que Mysa puede cambiar sin previo aviso.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra un issue en el [repositorio de GitHub](https://github.com/prohand/gladys-mysa/issues).
