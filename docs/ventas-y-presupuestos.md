# Ventas y presupuestos

Las dos usan el mismo editor (`src/renderer/src/Editor.tsx`) y la misma lógica (`src/main/negocio/operaciones.ts`).
Las dos se guardan en `operaciones`, con `tipo` igual a `venta` o `presupuesto` y numeración correlativa por tipo.

## Editor

- **Buscador de productos:** busca por nombre, código, código del proveedor, marca o categoría. Se maneja con las flechas y Enter. Muestra el precio contado y el stock, con primero el código exacto y después lo que hay en stock.
  - En una venta, repetir un producto suma cantidad.
  - En un presupuesto, repetirlo agrega otro renglón (puede ser otra opción).
- **Ítems escritos a mano:** se agregan con «+ Ítem escrito a mano». El precio de cada renglón se puede cambiar.
- **Bajo costo:** se marca cuando el precio contado, ya con el descuento, queda por debajo del costo con IVA.
- **Cliente:**
  - Se puede buscar uno cargado (muestra su saldo).
  - Se puede cargar uno nuevo en el momento, con teléfono y vehículo.
  - Se puede escribir solo un nombre.
  - Vacío es consumidor final.
  - Al elegir un cliente con un solo vehículo, se completa el campo Vehículo.
- **Presupuesto:** tiene título y la opción «Son opciones para elegir». Con esa opción no se suma el total, y el documento muestra «Opción 1, 2…».
- **Venta:**
  - Modo Contado o Lista. Lista es el contado más el recargo, redondeado.
  - Uno o más pagos, cada uno con su medio.
  - Muestra lo que queda después de la comisión de cada medio.
  - Si falta cobrar, el saldo queda en la cuenta del cliente. Para eso hace falta un cliente cargado.
- **Borrador:** lo nuevo se guarda solo en el equipo (localStorage) hasta que se guarda o se descarta.
- **Totales:** los calcula el proceso principal (`ops:calcular`) con las mismas reglas que al guardar.

## Listas y detalle

- **Filtros:** texto, mes y estado.
  - Presupuestos: abiertos, vendidos, perdidos, todos o anulados.
  - Ventas: con saldo pendiente o anuladas.
- **Pasar a venta:** abre el editor con los ítems del presupuesto, a precios de hoy.
  - Si eran opciones, se dejan solo las elegidas.
  - Al guardar, el presupuesto queda «vendido» y enlazado a la venta.
- **Estado del presupuesto:** se puede marcar perdido o reabrir.
- **Anular / recuperar:** pide confirmación.
  - Una venta anulada no cuenta para stock, caja ni cuenta corriente.
  - Si venía de un presupuesto, el presupuesto vuelve a quedar abierto.
  - Una venta con factura electrónica aprobada no se anula: necesita una nota de crédito.
- **WhatsApp:** copia un texto con formato de WhatsApp. Para un presupuesto incluye contado, lista y cuotas de cada ítem.
- **Imagen / PDF / JPG:** `src/main/documentos.ts` arma un HTML de 1080 px con la marca (Archivo embebida, logo, naranja y negro). Lo dibuja en una ventana oculta:
  - El PDF sale en una sola página del alto del contenido (`printToPDF`).
  - La imagen sale de `capturePage`, en una ventana *offscreen*.
  - «Copiar imagen» la deja en el portapapeles para pegarla en WhatsApp.
- **Leyendas:** el presupuesto dice «Válido por N días» (Ajustes → precios → validezPresupuesto). La venta dice «Documento no válido como factura».

## Stock

`stockActual` = stock inicial + compras y ajustes − ventas no anuladas.

Vender un combo descuenta sus componentes (`combo_items`). Los combos no tienen stock propio.

## Inicio

- Vendido en el mes y en el día.
- Cuánto deben los clientes (saldo inicial + ventas − pagos − cobros).
- Lo cobrado en efectivo (neto de pagos en la cuenta Caja). Todavía no descuenta gastos ni retiros.
- Presupuestos abiertos.
- Productos con stock negativo o por debajo del mínimo.
