# Relevamiento del prototipo del cliente — "Sistema Alemar"

Fuente: artifact armado por el cliente (copia local en `referencias/prototipo-cliente.html`, fuera de git).
Negocio: **Alemar Accesorios**, venta y colocación de accesorios para autos y camionetas (tapas de caja, defensas, estribos, enganches, fundas, etc.).

El prototipo es una web de una sola página que guarda en una base en la nube de Claude. Nuestro sistema será una **aplicación de escritorio para PC** que tiene que cubrir todo esto, y además **facturar electrónicamente con ARCA** (en el prototipo la factura se hace aparte, en ARCA o Cianbox, y solo se anota el número a mano).

---

## 1. Menú / módulos

| Módulo | Qué hace |
|---|---|
| Inicio | Indicadores del mes y listas de pendientes |
| Vender | Editor de venta nueva |
| Presupuestos | Lista + editor de presupuestos (con asistente IA) |
| Ventas | Lista de ventas |
| Productos y stock | ABM de productos, combos, fotos, importación, cambio de precios masivo |
| Compras | Lista + editor de compras a proveedores |
| Clientes | ABM + cuenta corriente |
| Proveedores | ABM + cuenta corriente |
| Caja | Saldos por cuenta, movimientos, gastos, ingresos, pases, arqueo |
| Informes | Resultado (ganancia) del mes |
| Ajustes | Datos del negocio, precios, medios de pago, márgenes, reglas del asistente, copia de seguridad |

---

## 2. Entidades y campos

### Producto
| Campo | Significado |
|---|---|
| `cod` | Código (único entre productos activos) |
| `n` | Nombre. Formato sugerido: "Producto Marca - Vehículo Años" |
| `cat` | Categoría |
| `mar` | Marca |
| `c` | Costo sin IVA |
| `iva` | Alícuota IVA % (por defecto 21) |
| `mg` | Margen % propio (si falta, se usa el margen de la categoría) |
| `pf` | Precio contado fijo con IVA (si está, manda sobre el margen) |
| `si` | Stock inicial (el stock actual = inicial + movimientos). Vacío = "sin contar" |
| `min` | Stock mínimo: avisa si baja de ese número |
| `fotos` | Hasta 3 fotos (se reducen a 1400 px, JPG). Salen en el presupuesto |
| `kit` | Si es combo: lista de `{p: producto, q: cantidad}` |
| `off` | Deshabilitado |

**Combos (kits):** precio = suma de los precios de los componentes; costo = suma de los costos (si falta alguno, queda sin costo); stock = mínimo de `stock componente / cantidad`. Vender un combo descuenta stock de cada componente. Los combos no se pueden comprar.

Acciones: guardar, copiar (duplicar sin código ni stock), historial de movimientos, deshabilitar/habilitar. Si se cambia el stock a mano se genera una operación "Ajuste de stock" con nota "Corrección de stock: de X a Y".

### Cliente / Proveedor
| Campo | Cliente | Proveedor |
|---|---|---|
| `n` Nombre | ✓ | ✓ |
| `tel` Teléfono | ✓ | ✓ |
| `veh` Vehículo | ✓ | — |
| `fan` Nombre de fantasía | — | ✓ |
| `dom` Domicilio | ✓ | ✓ |
| `cuit` CUIT / DNI | ✓ | ✓ |
| `loc` Localidad | ✓ | ✓ |
| `nota` | ✓ | ✓ |
| `si` / `sif` Saldo inicial y su fecha | ✓ | ✓ |
| `off` Dado de baja (solo si saldo = 0) | ✓ | ✓ |

> Para ARCA hará falta sumar: **condición frente al IVA** (RI, Monotributo, Consumidor Final, Exento) y tipo de documento (CUIT / DNI / CUIL).

### Operación (todo movimiento es una operación)
Tipos (`t`): `venta`, `pres` (presupuesto), `compra`, `cobro`, `pago`, `gasto`, `ingreso`, `ajuste` (de stock), `transf` (pase entre cuentas), `ajcaja` (ajuste de caja / arqueo), `ajc` y `ajs` (ajuste o nota de crédito en cuenta de cliente / proveedor).

Campos comunes: `id`, `n` (número correlativo por tipo), `f` (fecha), `ts`, `ent` / `entN` (cliente o proveedor y su nombre), `tot`, `nota`, `an` (anulada), `pagos[]`.

- Venta / presupuesto: `veh` vehículo, `modo` (`contado` o `lista`), `desc` descuento %, `items[]`.
- Presupuesto: además `tit` título, `ops` (son opciones a elegir, no se suman), `est` (`abierto` / `vendido` / `perdido`).
- Venta: `fac` número de factura anotado a mano, `deP` presupuesto de origen.
- Compra: `comp` n° de comprobante del proveedor, `conIva` (sumar IVA a los costos), `upd` (actualizar el costo de los productos).
- Gasto / ingreso: `cat` rubro.

Ítem: `p` producto (vacío = ítem escrito a mano), `cod`, `d` descripción, `q` cantidad, `u0` precio contado (o costo s/IVA en compras), `u` precio unitario efectivamente cobrado, `k` costo, `iva`, `kit`.

Pago: `m` medio de pago, `a` importe, `cta` cuenta a la que entra, `neto` lo que queda después de la comisión.

**Anular** una operación (con doble confirmación) revierte solo stock, cuenta corriente y caja, porque todo se recalcula desde las operaciones. Se puede recuperar.

### Configuración (Ajustes)
- `nombre` ("Alemar Accesorios"), `dir` dirección, `tel` WhatsApp.
- `listaPct` = 25: recargo del precio de lista sobre contado.
- `red` = 1000: redondear precios hacia arriba a múltiplos de $1000.
- `valDias` = 7: validez del presupuesto.
- `cats`: margen % por categoría.
- `reglas`: reglas para el asistente de presupuestos (ver §6).
- `medios` de pago (nombre, cuenta donde entra, recargo %):

| Medio | Cuenta | Recargo |
|---|---|---|
| Efectivo | Caja | 0 |
| Transferencia | Banco | 0 |
| Mercado Pago 3 cuotas | Mercado Pago | 23 % |
| Mercado Pago 6 cuotas | Mercado Pago | 39 % |
| ViüMi Macro 3 cuotas | ViüMi | 13 % |
| ViüMi Macro 6 cuotas | ViüMi | 20 % |
| +Pagos Nación 6 cuotas | +Pagos Nación | 23 % |

(Se pueden agregar o editar desde Ajustes.)

---

## 3. Reglas de precios

- **Precio contado** = `redondeo( costo × (1 + IVA) × (1 + margen) )`, salvo que haya precio fijo. Margen = el del producto o, si no tiene, el de su categoría.
- **Precio de lista** = `redondeo( contado × (1 + listaPct) )`. Es el precio para pagar hasta en 6 cuotas fijas.
- **Cuota** = `ceil(lista / 6)`.
- "% OFF" contado = `100 − 100 / (1 + listaPct)` (con 25 % da 20 % OFF).
- Redondeo: siempre hacia arriba al múltiplo de `red`.
- En la venta se elige el modo **Contado** o **Lista / 6 cuotas**, y eso cambia el precio de todos los ítems.
- El descuento % se aplica sobre el total.
- Aviso "vendés por debajo del costo" si el precio < costo con IVA.
- **Comisión del medio de pago**: neto = importe / (1 + recargo). La diferencia va a "Comisiones de tarjetas" en el informe.
- **Cambiar precios en masa**: % sobre el costo y el precio fijo, filtrando por categoría y marca. Pide confirmación con la cantidad de productos.

---

## 4. Pantallas en detalle

### Inicio
- Indicadores: **Vendido este mes** (cantidad de ventas y lo vendido hoy), **Te deben** (total y cantidad de clientes), **Debés a proveedores**, **En efectivo** (saldo de la cuenta Caja).
- **Para pedir al proveedor**: productos con stock negativo o por debajo del mínimo.
- **Presupuestos abiertos**.
- Botones: Nuevo presupuesto, Nueva venta.

### Editor de Venta / Presupuesto / Compra
- Buscador de productos con sugerencias (nombre, código, categoría, marca; se maneja con flechas y Enter; muestra precio y stock; primero los que tienen stock).
- "+ Ítem escrito a mano" y "+ Producto nuevo" (sin salir del editor).
- Cliente o proveedor con buscador, "+ nuevo" y el **saldo** a la vista. Al elegir cliente se completa el vehículo.
- Venta / presupuesto: Vehículo, modo Contado / Lista. Compra: N° de comprobante, "Sumar IVA a los costos", "Actualizar el costo de los productos".
- Presupuesto: Título y "Son opciones para elegir (no sumar)".
- Fecha, Descuento %, Nota.
- Pagos: uno o varios medios con su importe; muestra "Te quedan $X después de la comisión". Muestra "Queda en cuenta" o "Vuelto / a favor".
- Presupuesto en contado: muestra también "En 6 cuotas: 6 × $X".
- Validaciones: al menos un ítem; la compra necesita proveedor; una venta con saldo pendiente necesita un cliente cargado (consumidor final paga todo).
- Se guarda un **borrador** automáticamente mientras se escribe.
- Numeración correlativa por tipo.

### Listas (Presupuestos, Ventas, Compras)
- Filtros: texto (nombre, producto, vehículo, número), mes, estado.
  - Presupuestos: abiertos, vendidos, perdidos.
  - Ventas: con saldo, **sin factura anotada**, anuladas.
- Columnas: Fecha, N°, Cliente/Proveedor (con detalle de ítems), Estado (pagada / debe $X / anulada / estado del presupuesto, y "Fact. N°"), Total.
- "Bajar planilla" (CSV con `;`).

### Detalle de operación
- Ítems, totales, pagos.
- Venta: campo **"N° de factura (la que hiciste en ARCA o Cianbox)"** → **esto es lo que reemplaza la integración con ARCA**.
- Presupuesto: **Pasar a venta** (copia los ítems y lo marca como vendido al guardar), Marcar perdido / Reabrir.
- Bajar **imagen JPG**, bajar **PDF**, **Copiar para WhatsApp**, Editar, Anular.

### Documento para el cliente (imagen / PDF)
Ancho 1080 px, colores de marca naranja `#f36b10` y negro `#17120f`, tipografía Archivo, logo arriba.
- Presupuesto: título, cliente · vehículo, fecha, N°, "Válido por 7 días"; por ítem: fotos (1, 2 o 3 con distintas grillas), código, **Precio de lista**, **Hasta 6 cuotas fijas de**, **Precio contado (20 % OFF)**; totales si no son opciones. Bloque "Incluye": Colocación sin cargo · Precio de lista hasta 6 cuotas fijas con tarjeta de crédito · Precio contado: efectivo o transferencia (X % OFF) · Todos los precios con IVA incluido · nota.
- Venta: "Comprobante de venta", importes, descuento, total, pagos, saldo pendiente y **"Documento no válido como factura."**
- Pie: nombre · dirección · WhatsApp.

### Productos y stock
- Filtros: texto, categoría, marca y estado (con stock, sin stock, sin contar, sin costo, combos, deshabilitados).
- Columnas: Producto (con foto, código y marca), Categoría, Costo s/IVA, Contado, Lista, Stock (verde, naranja si está bajo el mínimo, rojo si es negativo).
- Ficha del producto: calcula en vivo "Contado $X · Lista $Y (6 × $Z) · ganás $W sin IVA".
- **Importar planilla** (Excel o CSV, o pegando filas de Excel): mapeo de columnas Código, Producto, Categoría, Marca, Costo sin IVA, Precio contado final y Stock. Si el código existe, actualiza; si no, crea. Deduce el margen cuando el precio coincide con el calculado. También acepta pegar una copia de seguridad JSON.
- Bajar planilla CSV.

### Clientes / Proveedores
- Lista con búsqueda, filtro "Solo con saldo" y columna "Te debe" / "Le debés".
- **Cuenta corriente**: saldo inicial + ventas (o compras) + lo pagado + cobros (o pagos) + ajustes, con saldo acumulado.
- Acciones: Registrar cobro o pago (con número correlativo), **Nota de crédito / ajuste** (negativo baja el saldo; no toca caja ni stock), Copiar resumen para WhatsApp (últimos 20 movimientos).

### Caja
- Saldo por cuenta (Caja, Banco, Mercado Pago, ViüMi, …), con **"Contar y ajustar"** (arqueo: se carga lo contado y la diferencia queda como ajuste).
- Movimientos filtrados por fecha desde/hasta y cuenta; totales de entradas y salidas.
- Botones: Pasar entre cuentas, Ingreso, Cargar gasto (con rubro).

### Informes (por mes)
- Vendido con IVA − IVA = Ventas netas − Costo de lo vendido − Comisiones de tarjetas − Gastos = **Ganancia** (y % sobre lo neto).
- Aviso si hay ítems vendidos sin costo cargado.
- Gastos por rubro.
- Rankings (cantidad, vendido, ganancia), hasta 12 filas.

### Ajustes
- Datos del negocio, % de lista, redondeo, validez del presupuesto, reglas del asistente, medios de pago y margen por categoría.
- **Bajar copia de seguridad** (JSON con todo).

---

## 5. Cálculos derivados (nada se guarda: todo se recalcula de las operaciones)
- Stock = inicial ± ventas, compras y ajustes (no cuenta las anuladas).
- Saldo de cliente = inicial + (venta − pagado) − cobros + ajustes.
- Saldo de proveedor = inicial + (compra − pagado) − pagos + ajustes.
- Caja por cuenta = Σ pagos (ventas, cobros e ingresos suman el neto; compras, pagos y gastos restan).

---

## 6. Asistente de presupuestos con IA
En "Nuevo presupuesto" hay una caja: *"Pedilo como me lo pedirías por chat"* (por ejemplo: "haceme un presupuesto de tapa rígida para Amarok 2020, para Juan Pérez"; o, sobre uno armado: "sacá la Kraken y ponele 5 % de descuento"). Con la lista de productos, las reglas del negocio y el presupuesto actual, el modelo devuelve un JSON con `titulo, cliente, vehiculo, opciones, descuento, nota, items[{id, desc, cantidad, precio}], mensaje`. Tiene botón "Frenar".

Reglas del negocio cargadas por defecto (editables):
- Cada producto es una opción aparte, salvo que pida un combo o "todo junto".
- Si pide un tipo de producto sin marca, poné todas las opciones que haya para ese vehículo.
- La caja de la Amarok es la misma en todas las generaciones: sirven las mismas tapas.
- La Renault Alaskan usa la misma tapa que la Nissan Frontier 2016+.
- "Defensa baja" es la Steel Tiger (DBN negra, DBI inoxidable). "Talampaya" es la de Bracco.
- Los estribos van siempre con soportes y los enganches con acople: usá los productos de las categorías "Combos". El estribo, el soporte, el enganche o el acople sueltos van solo si los piden así o si no hay combo para ese vehículo (ahí poné los dos).
- El enganche ST5 va con acople amortiguado y el ST1 con acople común. "Sin cabezal" es sin acople.
- Las fundas Coversaxs son universales: sirven para cualquier camioneta.
- Si no hay stock se ofrece igual, porque se pide al proveedor.
- La colocación es siempre sin cargo.

> En la app de escritorio esto requiere una API key de Anthropic (costo por uso) o dejarlo como etapa 2.

---

## 7. Qué agrega nuestro sistema (fuera del prototipo)
1. **App de escritorio para PC** (Windows), con base de datos local y copias de seguridad.
2. **Facturación electrónica ARCA (WSFE)** integrada a la venta: Factura A/B/C, notas de crédito y débito, CAE, punto de venta, condición de IVA del cliente, QR obligatorio, PDF de la factura. Reemplaza el campo "N° de factura" que hoy se carga a mano.
3. **Migración de datos**: importar la copia de seguridad JSON del prototipo (productos, clientes, proveedores, operaciones y configuración).

## 8. Definiciones confirmadas (23/12/2026)
- **Responsable Inscripto** → emite **Factura A** (a RI) y **Factura B** (a consumidor final, monotributo, exento), con sus notas de crédito y débito.
- Tiene CUIT, punto de venta y certificado (el CUIT se carga en Ajustes, no va al repo).
- **Una sola PC** al principio, quizás varias más adelante → base SQLite local, con el acceso a datos aislado para poder pasar a un servidor en la red sin rehacer la app.
- Estética: basarse en el logo (naranja `#f36b10`, negro y blanco; letra itálica y veloz).

## 9. Material en Google Drive (carpeta del cliente)
- **Logo** (`logo Alemar.pdf`; versión PNG tomada del prototipo).
- **Listas de precios por rubro**, minoristas y mayoristas (diciembre 2026, en PDF): tapas rígidas, defensas, estribos, enganches, barras antivuelco, mariposeros, alfombras y fundas. Marcas: Steel Tiger (Top Tiger), Kraken, Bracco, Ziel, Coversaxs. Cada producto tiene código, vehículo, **precio de lista (6 cuotas)** y **contado (20 % OFF)**, igual que en el prototipo. Además están los PDF de los proveedores (Steel Tiger, noviembre 2026). Sirven para la carga inicial de productos.
  - ⚠️ Hay una **lista mayorista**: hay que preguntar si venden también a revendedores con otra lista de precios.
- **Base comercial (planilla)**: 134 clientes con tipo y número de documento, **condición de IVA**, dirección de facturación y localidad; vehículos por cliente; "equipamiento" (qué accesorio tiene o le falta cada vehículo); ventas y su detalle, sacados de comprobantes **A, B, C y notas de pedido X** del sistema anterior; y una hoja de **seguimiento** (prioridad, estado, próximo contacto).
- **Base de datos clientes (planilla chica)**: ficha comercial con ciudad, edad, ocupación, cómo nos conoció, referido por, vehículo, color, modelo y año, uso, tiene, le falta, cuadrante (necesidad o deseo), valor (A, B o C), próximo contacto y forma de decidir.
- Reels y carruseles de Instagram: material de marketing, no hace falta para el sistema.

**Lo que esto agrega al alcance:**
1. **Varios vehículos por cliente** (el prototipo tiene uno solo, como texto).
2. **Equipamiento y faltantes por vehículo, con seguimiento comercial**: una especie de CRM para ofrecer lo que le falta a cada cliente.
3. **Importar** esa planilla de clientes y los catálogos.
4. Seguir emitiendo **notas de pedido X** (remito interno, sin valor fiscal) además de las facturas electrónicas.

## 10. Preguntas abiertas para el cliente
- ¿Facturan todas las ventas o solo algunas? ¿Facturan cuando se cobra o al vender?
- ¿Venden por mayor con otra lista de precios?
- ¿Qué número de punto de venta de factura electrónica (Web Services) van a usar? ¿Cuál era el del sistema anterior (en la planilla aparecen el 0003 para la A y el 0001 para la X)?
- ¿Usuarios con permisos distintos (vendedor / dueño)?
- ¿Quieren mantener el asistente con IA de presupuestos?
- ¿Siguen usando Cianbox? ¿Hay que importar datos de ahí?
- ¿Impresora fiscal o ticketera? (Con factura electrónica no hace falta, pero quizás quieran imprimir tickets.)
