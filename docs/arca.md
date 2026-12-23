# Facturación electrónica ARCA — plan técnico

Emisor: **Responsable Inscripto**. Web service: **WSFEv1** (factura electrónica sin detalle de ítems), con autenticación por **WSAA**.

## Comprobantes
| Código | Comprobante | Cuándo |
|---|---|---|
| 1 | Factura A | Cliente Responsable Inscripto (CUIT) |
| 6 | Factura B | Consumidor final, Monotributo, Exento |
| 3 / 8 | Nota de crédito A / B | Devolución, anulación o descuento sobre una factura |
| 2 / 7 | Nota de débito A / B | Recargos posteriores |

- La letra sale sola de la **condición de IVA del cliente** (dato obligatorio en el pedido: `CondicionIVAReceptorId`).
- Factura B a consumidor final: si el total supera el tope vigente, hay que identificar al comprador con DNI o CUIT. El tope se tiene que poder configurar.
- Los precios del sistema son con IVA incluido: neto = total / 1,21 (o según la alícuota de cada ítem), discriminado por alícuota en `AlicIva`.
- Una venta en cuotas con recargo: la factura va por el total cobrado; el recargo se suma a la base imponible.

## Flujo
1. **WSAA**: firmar con el certificado y la clave privada (CMS/PKCS#7) un TRA (`loginTicketRequest`) para el servicio `wsfe` → se obtiene `token` y `sign`, que duran 12 h y se guardan en caché.
2. `FECompUltimoAutorizado` (punto de venta y tipo) → próximo número = último + 1.
3. `FECAESolicitar` con importes, IVA, documento del receptor, condición de IVA, fechas y comprobante asociado (en las NC/ND).
4. Guardar el **CAE** y su vencimiento en `comprobantes`. Si hay rechazo, guardar las observaciones y dejar la venta sin facturar.
5. Generar el **PDF** con los datos fiscales y el **código QR** obligatorio (`https://www.afip.gob.ar/fe/qr/?p=<base64 del JSON>`).
6. Si hay corte de red o timeout después de enviar: **no reintentar a ciegas**. Primero `FECompConsultar` sobre el número esperado, para no duplicar ni saltear números.

## Implementación
- En el proceso principal de Electron (Node), sin intermediarios pagos: SOAP con `fetch` y XML armado a mano, y firma CMS con `node-forge` (o `openssl smime` como alternativa).
- Ambientes: **homologación** (`wswhomo` / `wsaahomo`) y **producción**, a elegir desde Ajustes.
- Certificado y clave privada: se guardan en la carpeta de datos de la app (fuera del repo) y la clave se protege con `safeStorage` de Electron.
- Tests contra homologación con un certificado de prueba del CUIT.

## Lo que hay que pedirle al cliente
- [ ] Certificado de **homologación** (o generarlo juntos con clave fiscal: "WSASS - Autogestión Certificados Homologación").
- [ ] Certificado de **producción** asociado al servicio "Facturación electrónica" (relación del CUIT con el computador fiscal).
- [ ] Número de **punto de venta** dado de alta como "RECE - Web Services" (no puede ser el de Comprobantes en línea).

## Pasos para el cliente (con clave fiscal, nivel 3 o más)

> Conviene hacerlo juntos en una videollamada compartiendo pantalla. **La clave fiscal no se manda nunca por chat ni por mail.**

1. **Punto de venta para Web Services.** En *Administración de puntos de venta y domicilios* → *A/B/M de puntos de venta* → *Agregar*. Elegir el sistema **"Factura Electrónica - Monotributo / Responsable Inscripto - Web Services"** (RECE). Anotar el número; tiene que ser uno nuevo, distinto del que usan en Comprobantes en línea o en otro sistema.
2. **Pedido de certificado (CSR).** Lo generamos nosotros en la PC del local; la clave privada **nunca sale de esa PC**:
   ```
   openssl genrsa -out alemar.key 2048
   openssl req -new -key alemar.key -subj "/C=AR/O=Alemar Accesorios/CN=alemar-sistema/serialNumber=CUIT <CUIT>" -out alemar.csr
   ```
3. **Certificado de producción.** En *Administración de Certificados Digitales* (si no aparece, se adhiere en *Administrador de Relaciones de Clave Fiscal → Adherir servicio*): *Agregar alias* (ej. `alemar-sistema`), subir el `alemar.csr` y descargar el `.crt`.
4. **Autorizar el certificado para facturar.** En *Administrador de Relaciones de Clave Fiscal* → *Nueva relación* → buscar *ARCA → WebServices → Facturación Electrónica* → en *Representante* elegir el computador fiscal con el alias del paso 3 → *Confirmar*.
5. **Homologación (pruebas).** Adherir el servicio **"WSASS - Autogestión Certificados Homologación"**. Ahí se crea otro certificado con un CSR (puede ser el mismo) y se le da acceso al servicio `wsfe`. Así probamos sin emitir facturas reales.
6. **Datos para imprimir en la factura:** razón social, domicilio comercial, número de Ingresos Brutos (Entre Ríos / ATER) y fecha de inicio de actividades.
