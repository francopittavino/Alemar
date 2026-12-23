# Estado del proyecto y cómo seguir

Última actualización: 23/12/2026.

## Hecho

| Módulo | Qué tiene | Doc |
|---|---|---|
| Base | Electron 45 + React 19 + SQLite local (`node:sqlite`), migraciones por `user_version` (van 4) | README |
| Productos y stock | Lista con fotos y filtros, ficha con historial de precios, combos, hasta 3 fotos por producto, importar lista de proveedor (Excel/CSV/PDF), aumento en masa | [listas-de-precios](listas-de-precios.md) |
| Ventas, presupuestos, compras | Editor único con borrador, cobros por medio de pago (con comisión), cuenta corriente, pasar a venta, perdido/reabrir, anular, WhatsApp, PDF e imagen (el presupuesto lleva fotos) | [ventas-y-presupuestos](ventas-y-presupuestos.md) |
| Clientes y proveedores | Ficha (IVA, CUIT validado, vehículos), cuenta corriente, cobros/pagos, ajustes, resumen por WhatsApp, baja | [clientes-caja-informes](clientes-caja-informes.md) |
| Caja | Saldo por cuenta, movimientos, gastos, ingresos, pases, arqueo | idem |
| Informes | Ganancia del mes, gastos por rubro, categorías, ranking, 6 meses | idem |
| Inicio | Vendido del mes, te deben, debés, efectivo, para pedir, presupuestos abiertos | — |
| Asistente (Claude) | Hace todo lo anterior con herramientas, sin pedir confirmación; preguntas con opciones en botones; botón para abrir lo que crea | [asistente](asistente.md) |

## Datos cargados en la PC de desarrollo (no están en el repo)
- `%APPDATA%/alemar/alemar.db`: 101 productos del catálogo de diciembre (sin costos), 134 clientes y 43 vehículos de la planilla del cliente.
- `%APPDATA%/alemar/fotos`: 60 fotos sacadas de las listas PDF (`scripts/fotos-desde-pdf.py`).
- `%APPDATA%/alemar/respaldos`: copia de la base de antes de importar los clientes.
- `referencias/` (gitignored): prototipo, catálogo, listas PDF y planilla de clientes. **Nunca subir material del cliente: el repo es público.**

## Próximos pasos (en orden)
1. **Ajustes**: datos del negocio (nombre, dirección, WhatsApp, CUIT, punto de venta), % de lista, redondeo, validez del presupuesto, medios de pago (nombre, cuenta, recargo), margen por categoría, reglas del asistente. Hoy salen de `config` con valores por defecto.
2. **Copia de seguridad**: botón en Ajustes para guardar/restaurar la base (y las fotos); copia automática diaria.
3. **Facturación ARCA (WSFE)**, cuando el cliente pase el certificado (guía en `docs/cliente`): WSAA + WSFEv1, Factura A/B, notas de crédito/débito, CAE, QR, PDF de la factura. Sumar la herramienta `facturar_venta` al asistente y reemplazar el aviso "la factura se hace aparte" del prompt. Tabla `comprobantes` ya creada.
4. **Seguimiento comercial**: la planilla trae faltantes por vehículo y una hoja de seguimiento (prioridad, estado, próximo contacto). Hoy los faltantes quedaron en la nota del vehículo.
5. **Ajuste de stock** a mano desde la ficha del producto (tipo `ajuste_stock` ya existe en el esquema) y "Bajar planilla" CSV en las listas.
6. **Instalador para Windows** (electron-builder; ojo con `resources/logo-alemar.png` → `asarUnpack`).

## Para revisar con el cliente
- 62 clientes con "Condición de IVA a confirmar" (quedaron como consumidor final); 23 DNI sin número; casi ninguno tiene teléfono.
- Costos de los productos (sin costo el informe muestra la ganancia inflada) y bonificación de Steel Tiger.
- ¿Facturan todas las ventas? ¿Lista mayorista? ¿Qué punto de venta usan para web services? ¿Enganches como combos con acople?

## Cómo probar
- `npm run typecheck` y `npx electron-vite build`.
- Cambios del proceso principal (`src/main`) necesitan reiniciar `npm run dev`; los de la interfaz se recargan solos.
- Para probar sin tocar la base real: `ALEMAR_DATOS=<carpeta> npm run dev` (o `electron .` con esa variable) sobre una copia hecha con `VACUUM INTO`.
- Lógica: un `.ts` suelto en la raíz que importe de `src/main/...`, empaquetado con `npx rolldown x.ts --format esm --platform node -d .tmp --external "node:*"` y ejecutado con `node`. Borrarlo después.
- Electron 45: el portapapeles es asíncrono (`clipboard.writeText` devuelve promesa; imágenes con `ClipboardItem`), `printToPDF` usa `margins` y no `marginType`.
