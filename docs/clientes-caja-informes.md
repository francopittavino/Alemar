# Clientes, proveedores, caja e informes

Lógica en `src/main/negocio/cuentas.ts`; pantallas en `src/renderer/src/Cuentas.tsx` (clientes y proveedores), `Caja.tsx` e `Informes.tsx`.
Nada se guarda calculado: saldos, caja y resultado salen siempre de las operaciones no anuladas.

## Clientes y proveedores
- Lista con búsqueda (nombre, teléfono, documento, localidad, vehículo), "Solo con saldo" y "Dados de baja". Muestra lo que te deben / les debés.
- Ficha del cliente: condición frente al IVA (RI, monotributo, CF, exento), tipo y número de documento (se valida el dígito verificador del CUIT/CUIL), domicilio, varios vehículos (modelo, año, patente, color) y saldo inicial con fecha.
- Ficha del proveedor: CUIT, fantasía, bonificación y si su lista trae IVA (lo usa "Actualizar con lista de precios"), saldo inicial.
- Cuenta corriente: saldo inicial, ventas/compras (con lo pagado en el momento), cobros/pagos y ajustes, con saldo acumulado.
- Acciones: registrar cobro o pago (uno o varios medios; en cobros con tarjeta entra el neto sin comisión), ajuste / nota de crédito (no toca caja ni stock), copiar resumen para WhatsApp (últimos 20), editar, dar de baja (solo con saldo 0). Cobros, pagos y ajustes se anulan con doble clic.

## Caja
- Saldo por cuenta (las de los medios de pago: Caja, Banco, Mercado Pago…) y total.
- Movimientos entre fechas y por cuenta, con entradas, salidas y comisiones.
- Cargar gasto (con rubro), ingreso, pasar entre cuentas y "Contar y ajustar" (arqueo: la diferencia queda como ajuste de caja).
- Signo: ventas, cobros e ingresos suman el neto; compras, pagos y gastos restan; pases y arqueos guardan el importe con signo.

## Informes (por mes)
- Vendido con IVA − IVA = ventas netas − costo de lo vendido (el costo guardado en la venta) − comisiones de tarjetas − gastos + otros ingresos = ganancia, y % sobre lo neto.
- El descuento de cada venta se reparte en proporción entre sus renglones.
- "Retiro de socios" (gasto) y "Aporte de socios" (ingreso) se muestran pero no cuentan en la ganancia.
- Aviso de renglones vendidos sin costo, gastos por rubro, cobros por medio, ventas por categoría, lo más vendido y los últimos 6 meses.

## Asistente
Herramientas: `registrar_cobro_o_pago`, `ajustar_cuenta`, `ver_cuenta_corriente`, `cargar_gasto_o_ingreso`, `pasar_entre_cuentas`, `ver_caja`, `informe_del_mes`.
