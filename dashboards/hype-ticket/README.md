# Hype Ticket

Boletera para los vendedores ambulantes de Acapulco: les permite actualizar su
metodología y canal de venta con boletos digitales en vez de boletos de papel.

Hype Ticket es un producto **separado de Hype Xperience**. No comparte datos,
cuentas ni catálogo con la app de Hype Xperience.

## Qué hace

- **Vender:** Cover Flow tipo iTunes con las tres embarcaciones. La portada
  centrada abarca todo el ancho del teléfono en proporción vertical 9:16; al
  tocarla gira y muestra a pantalla completa todo lo que ofrece esa
  embarcación (servicios, precios, horarios, regla de niños, punto de salida
  y teléfonos). Desde ahí se abre el panel de reserva.
- **Reserva:** servicio, fecha, horario con control de cupo por salida,
  número de personas, cliente y clave de socio (validada). El resumen muestra
  depósito, taquilla y total. Al aceptar se genera un boleto digital con
  folio consecutivo, código de reservación y código QR
  ("Escanear al abordar").
- **Ventas:** lista de boletos con cobro en taquilla, abordaje y cancelación.
- **Socios:** registro, edición, activación y desactivación de vendedores con
  clave única, y "Ver perfil" con sus datos y acumulados
  (ventas, personas, depósitos).
- **Corte del día:** totales del día por embarcación y por socio.
- Encabezado solo "Hype Ticket", tema Sistema / Claro / Oscuro, liquid glass
  en claro y oscuro, navegación flotante abajo (Vender, Ventas, Socios,
  Corte). Al rotar a horizontal se muestra lo mismo adaptado (portadas 16:10,
  panel de reserva en dos columnas), sin fusionar tarjetas.

## Embarcaciones (datos reales de los boletos impresos)

- **Yates Dinka** — Tour Tradicional a La Roqueta $300 ($100 reserva +
  $200 taquilla), salidas 11:00–15:00 (fines de semana y festivos desde
  10:00), niños hasta 3 años gratis, salida frente al Fuerte de San Diego.
  Snorkel Dinka $250 ($100 + $150), niños desde 5 años.
- **Yates Fiesta & Bonanza** — $450 ($100 depósito + $350 taquilla),
  Vespertino 16:30–19:00, Lunada 20:30–23:00, niños hasta 1.40 m gratis,
  barra libre nacional, Paseo del Pescador, no acepta tarjetas.
- **Palao Island Club** — Tour fondo de cristal $550 ($150 + $400),
  salidas 11:00 y 13:00; Snorkel $500 ($150 + $350), salidas 11:00–15:00;
  niños hasta 1.40 m pagan medio boleto, sin cancelaciones ni reembolsos.
  Muelle Palao, Costera Miguel Alemán No. 100.

Las fotos y los logotipos de las tarjetas son las fotos reales de cada
embarcación y sus logotipos oficiales, incrustados en el archivo.

## Datos de demostración

Socios y ventas empiezan en **0** y viven solo en la sesión (se guardan en
el almacenamiento local del navegador). No hay servidor ni base de datos.

## Cómo abrirlo

Abrir `index.html` en el navegador. Es un solo archivo autocontenido, sin
dependencias externas: no necesita servidor, instalación ni internet.
