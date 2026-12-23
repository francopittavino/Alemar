# Asistente con Claude

Panel a la derecha de todas las pantallas. El vendedor le escribe en lenguaje natural ("presupuesto de tapa rígida para una Hilux 2020, para Juan Pérez") y el asistente busca en el catálogo, encuentra o da de alta al cliente y arma el presupuesto. Además responde preguntas sobre precios, stock, clientes y ventas.

## Cómo funciona
- **API de mensajes de Claude** (`@anthropic-ai/sdk`), modelo `claude-opus-5-5`, esfuerzo `low`, con respuesta en streaming. El loop del agente corre en el proceso principal de Electron (`src/main/asistente/index.ts`), así las herramientas leen y escriben directo la base local.
- **Herramientas** (`src/main/asistente/herramientas.ts`), con entradas validadas con Zod:
  - Lectura: `buscar_productos`, `buscar_clientes`, `ver_cliente`, `buscar_proveedores`, `listar_operaciones` (ventas, presupuestos o compras), `ver_operacion`, `estado_del_negocio`, `resumen_ventas`.
  - Escritura: `crear_cliente`, `editar_cliente`, `agregar_vehiculo`, `guardar_producto` (alta o cambios), `crear_presupuesto`, `crear_venta` (nueva o desde un presupuesto, con cobros por medio de pago), `crear_compra`, `cambiar_estado_presupuesto`, `anular_operacion`, `aumentar_precios` (por categoría, marca o proveedor). Ventas y compras pasan por `guardarOperacion`, con las mismas validaciones que la pantalla.
  - `preguntar`: cuando le falta un dato, en vez de escribir la pregunta la muestra con 2 a 5 opciones en botones y un campo abajo para responder otra cosa. El turno se corta ahí (`index.ts` la intercepta, no se ejecuta) y el próximo mensaje del usuario vuelve como `tool_result` de esa pregunta.
  - Facturación ARCA: todavía no hay herramienta; se agrega cuando esté el servicio WSFE (falta el certificado del cliente). **Se ejecutan directamente, sin confirmación** (pedido del usuario, 2026-12-23). El código de confirmación sigue en las herramientas (`confirmar`), pero el proceso principal siempre responde que sí. Para volver a pedir confirmación, alcanza con cambiar ese callback en `src/main/index.ts`.
- Cuando crea un presupuesto, una venta o una compra, en la charla aparece un botón «Abrir … N° X» que muestra el detalle (con WhatsApp, imagen, PDF y Pasar a venta). El modelo responde solo una línea («Listo, presupuesto N° X»).
- Respuestas: `effort: low`, `max_tokens: 8000`, y el prompt pide 1 a 3 líneas, sin explicar los pasos. En la charla quedan solo las respuestas: los pasos se ven mientras trabaja y después se ocultan.
- Los precios los calcula siempre el sistema (`src/main/negocio/`), nunca el modelo: contado, lista = contado + 25 % redondeado a $1000, y cuota = lista / 6.
- Las **reglas del negocio** (Amarok, Alaskan = Frontier, combos de estribos y enganches, etc.) están en la configuración `asistente.reglas` y entran en el prompt.
- Prompt caching automático: el prompt y las herramientas se cachean, así cada vuelta de la conversación sale más barata.
- Si el modelo principal rechaza un pedido, se reintenta solo con otro modelo (`fallbacks: "default"`).

## Clave de la API
- **En la PC del cliente:** el panel pide una clave de la API de Claude la primera vez y la guarda **cifrada con DPAPI de Windows** (`safeStorage`) en `%APPDATA%/alemar/claude.key`. No queda en la base ni en el repo.
- **En desarrollo:** si no hay clave guardada, usa las credenciales del entorno (`ant auth login` o `ANTHROPIC_API_KEY`).
- **Cambiar la clave:** botón «Clave» en el encabezado del asistente. La nueva reemplaza a la anterior, y también se puede quitar. Como el cifrado depende del usuario de Windows, la clave no viaja si se copia la base o la carpeta a otra PC.
- La clave se saca de una cuenta de la **Claude Console** (platform.claude.com), con crédito cargado. Lo ideal es que sea una cuenta a nombre del cliente, así el consumo se le factura a él.

## Costo aproximado
Claude Opus 5.5 cuesta USD 4 por millón de tokens de entrada y USD 20 por millón de salida; lo cacheado sale USD 0,20 por millón. Armar un presupuesto suele llevar entre 3 y 6 vueltas, del orden de algunos centavos de dólar. Para bajar el costo se puede cambiar a Sonnet 5.5 o Haiku 5.5.

## Próximos pasos
- Pasar un presupuesto a venta y **facturarlo con ARCA** desde el asistente (con confirmación).
- Generar la imagen o el PDF del presupuesto y el texto para WhatsApp.
- Usar el equipamiento de cada vehículo para sugerir lo que le falta.
- Pantalla de Ajustes para editar las reglas y la clave.
