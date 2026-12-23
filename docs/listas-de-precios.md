# Listas de precios y actualización de precios

Los proveedores mandan listas nuevas seguido (Steel Tiger, Bracco, Kraken, Ziel, Coversaxs...). El sistema las lee y
actualiza los productos **en dos pasos**: primero muestra qué cambia y después aplica solo lo que el usuario deja marcado.

Está en **Productos y stock → Actualizar con lista de precios**.

## Qué archivos acepta

| Formato | Cómo se lee |
|---|---|
| Excel (`.xlsx`, `.xls`, `.ods`) | Cada hoja es una tabla. Se busca la fila de encabezados entre las primeras 15. |
| CSV / TXT | Separador `;`, `,` o tabulador (se detecta solo). |
| Filas pegadas | Copiar en Excel y pegar en la ventana. |
| PDF | Listas con una fila por producto: **código + descripción + uno o más precios**. Se arma la tabla por posición del texto (las descripciones en dos renglones se unen). Funciona con las listas de Steel Tiger y con los catálogos propios de Alemar. Un PDF escaneado (imagen) no se puede leer. |

Los importes se entienden en formato argentino o de planilla: `$ 1.494.000`, `$439.704,71`, `1494000`, `1,494,000.50`.

## Paso a paso

1. **Columnas**: el sistema adivina qué es cada columna por el encabezado (`Código`, `Descripción`, `SIN IVA`,
   `Contado`, `Lista`...). Se puede corregir. El código es obligatorio: con él se encuentra cada producto
   (se compara sin espacios ni mayúsculas, con el código propio o el código del proveedor).
2. **Proveedor y costos** (si la lista trae costos):
   - **Bonificación %**: el descuento que el proveedor le hace a Alemar sobre su lista.
   - **La lista incluye IVA**: si los precios vienen con IVA, se descuenta para guardar el costo sin IVA.
   - Cada proveedor **recuerda** su bonificación y si su lista trae IVA, para la próxima vez.
   - **Productos con precio fijo**: si cambia el costo, el precio fijo puede **subir en la misma proporción**
     (por defecto) o quedar como está.
3. **Productos**: "Crear los que no tengo" (para cargar el catálogo propio; en listas de proveedores conviene
   dejarlo apagado, porque traen cientos de productos que Alemar no vende) y "Cambiar también nombre, categoría y marca".
4. **Vista previa**: cuántos cambian, cuántos suben y bajan, los que no se usan (y por qué), y para cada producto el
   costo y el precio contado antes → después con la variación. Se puede destildar cualquier fila.
5. **Aplicar**: se guarda todo junto (si algo falla no queda nada a medias) y queda el **historial**: en la ficha de
   cada producto se ve cada cambio de costo y precio, con la fecha y el archivo de donde vino.

### Cómo se calcula el precio

- Costo guardado = precio de la lista (sin IVA) × (1 − bonificación).
- Si la lista trae **precio contado** (el catálogo propio) y ese precio sale igual con costo + IVA + margen,
  el producto queda sin precio fijo; si no, se guarda como precio fijo.
- Si trae solo **precio de lista** (cuotas), el contado se saca de ahí (lista = contado + 25 %, redondeado).
- Si el contado queda **por debajo del costo con IVA**, la fila se marca "bajo costo" y arriba aparece un aviso.
  Casi siempre es que falta la bonificación del proveedor o marcar que la lista trae IVA.

## Aumento en masa

**Productos y stock → Aumento en masa**: un porcentaje (negativo para bajar), filtrando por categoría, marca y/o
proveedor, aplicado al costo y al precio fijo, solo al costo o solo al precio fijo. También con vista previa y
destildando filas. El asistente puede hacerlo: *"subí 8 % las tapas Kraken"* (muestra cuántos productos y pide confirmación).

## Datos del cliente

Los catálogos y listas reales **no van al repositorio** (es público). Se guardan en `referencias/` (ignorada por git)
y se cargan desde la app. Ahí quedó `referencias/catalogo-alemar-2026-12.csv` con los 101 productos de los
catálogos de diciembre 2026 (8 categorías), listo para importar con "Crear los que no tengo".

## Pendiente de confirmar con el cliente

- **Bonificación de Steel Tiger**: con la lista de noviembre sin bonificación, el costo con IVA de varias defensas
  y enganches queda **por encima** del precio contado del catálogo (ej. DBN109: costo $262.655 + IVA = $317.812 vs.
  contado $287.000). Falta saber qué descuento le hace Steel Tiger a Alemar.
- Los enganches del catálogo se venden **con acople** (mismo código que el enganche solo de la lista de Steel Tiger):
  conviene armarlos como combos (enganche + acople) para que el costo sea el de los dos.
- Listas en Excel de los otros proveedores, para probarlas.
