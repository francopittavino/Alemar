# Alemar

Sistema de gestión para **Alemar Accesorios** (accesorios para autos y camionetas): ventas, presupuestos, productos y stock, compras, clientes y proveedores con cuenta corriente, caja, informes y **facturación electrónica ARCA**.

Aplicación de escritorio para Windows hecha con Electron, React, TypeScript y SQLite local (`node:sqlite`).

## Desarrollo

```bash
npm install
npm run dev        # abre la app con recarga en caliente
npm run typecheck
npm run build
```

La base de datos se crea sola en `%APPDATA%/alemar/alemar.db`. Para probar con otra carpeta de datos: `ALEMAR_DATOS=C:\ruta npm run dev`.

## Documentación
- **[Estado del proyecto y próximos pasos](docs/estado.md)** ← empezar por acá
- [Relevamiento del prototipo y del material del cliente](docs/relevamiento-prototipo.md)
- [Plan de facturación ARCA y pasos para el cliente](docs/arca.md)
- [Asistente con Claude](docs/asistente.md)
- [Listas de precios de proveedores y aumentos](docs/listas-de-precios.md)
- [Ventas, presupuestos y compras](docs/ventas-y-presupuestos.md)
- [Clientes, proveedores, caja e informes](docs/clientes-caja-informes.md)
- [Guía ARCA para el cliente (PDF)](docs/cliente/Guia-ARCA-Alemar.pdf)

## Estructura
```
src/main/       proceso principal: ventana, base de datos, documentos (PDF/imagen), fotos, asistente, ARCA (próximamente)
src/main/negocio/   reglas de negocio: precios, stock, operaciones, cuentas, caja e informes (las usan las pantallas y el asistente)
src/main/asistente/ agente de Claude: loop, herramientas y clave cifrada
src/main/importacion/ lectura de listas de precios (Excel, CSV, PDF)
src/preload/    puente seguro entre la interfaz y el proceso principal
src/renderer/   interfaz (React)
scripts/        cargas puntuales: fotos desde las listas PDF, clientes desde la planilla
```
