# Ventas, presupuestos y compras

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

## Compras

Usan el mismo editor y la misma lista, con `tipo` igual a `compra`.

- **Proveedor:** es obligatorio. Se busca uno cargado (con lo que le debés) o se carga uno nuevo en el momento.
- **Factura o remito:** se anota el N° de factura o remito del proveedor (`comprobante_proveedor`), y se puede buscar por ese número.
- **Costos:** el buscador muestra el costo actual y no ofrece combos, porque los combos no se compran.
  - Cada renglón lleva el **costo unitario sin IVA** (en `precio_contado`) y tiene que ser mayor a 0.
  - Si cambió respecto del costo de la ficha, se marca «antes $X (±%)».
- **Sumar IVA a los costos (factura A):** el total suma el IVA de cada producto. Sin la marca, el total es la suma de los costos.
- **Actualizar el costo de los productos:** al guardar, pasa el costo a la ficha del producto.
  - El precio contado se recalcula con el margen.
  - Si el producto tiene precio fijo, sube o baja en la misma proporción, redondeado como en Ajustes.
  - El cambio queda en el historial de precios como «Compra N° X · proveedor».
  - Anular la compra no deshace el cambio de costo.
- **Pagos:** lo que no se paga queda en la cuenta del proveedor.
  - Saldo del proveedor = saldo inicial + (compras − lo pagado en ellas) − pagos + ajustes.
  - Los pagos de compras salen enteros de su cuenta (no hay comisión).
- **Stock:** suma. Un producto «sin contar» empieza a contar desde 0 cuando se compra.

## Stock

`stockActual` = stock inicial + compras y ajustes − ventas no anuladas.

Vender un combo descuenta sus componentes (`combo_items`). Los combos no tienen stock propio.

## Inicio

- Vendido en el mes y en el día.
- Cuánto deben los clientes (saldo inicial + ventas − pagos − cobros).
- Cuánto les debés a los proveedores.
- El efectivo: lo cobrado en la cuenta Caja menos lo que se pagó desde ahí en compras. Todavía no descuenta gastos ni retiros.
- Presupuestos abiertos.
- Productos con stock negativo o por debajo del mínimo.
