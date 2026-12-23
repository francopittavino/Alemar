// Esquema de la base local (SQLite). Cada migración se aplica una sola vez,
// en orden, y queda registrada en PRAGMA user_version.
export const REGLAS_ASISTENTE = `- Cada producto es una opción aparte, salvo que pida un combo o "todo junto".
- Si pide un tipo de producto sin marca, poné todas las opciones que haya para ese vehículo.
- La caja de la Amarok es la misma en todas las generaciones: sirven las mismas tapas.
- La Renault Alaskan usa la misma tapa que la Nissan Frontier 2016+.
- "Defensa baja" es la Steel Tiger (DBN negra, DBI inoxidable). "Talampaya" es la de Bracco.
- Los estribos van siempre con soportes y los enganches con acople: usá los productos de las categorías "Combos". El estribo, el soporte, el enganche o el acople sueltos van solo si los piden así o si no hay combo para ese vehículo (ahí poné los dos).
- El enganche ST5 va con acople amortiguado y el ST1 con acople común. "Sin cabezal" es sin acople.
- Las fundas Coversaxs son universales: sirven para cualquier camioneta.
- Si no hay stock se ofrece igual, porque se pide al proveedor.
- La colocación es siempre sin cargo.`

export const MIGRACIONES: string[] = [
  /* 1: estructura inicial */ `
  CREATE TABLE config (
    clave TEXT PRIMARY KEY,
    valor TEXT NOT NULL            -- JSON
  );

  CREATE TABLE categorias (
    id      INTEGER PRIMARY KEY,
    nombre  TEXT NOT NULL UNIQUE,
    margen  REAL                   -- % por defecto para sus productos
  );

  CREATE TABLE productos (
    id          INTEGER PRIMARY KEY,
    codigo      TEXT,
    nombre      TEXT NOT NULL,
    categoria_id INTEGER REFERENCES categorias(id),
    marca       TEXT,
    costo       REAL,              -- sin IVA
    iva         REAL NOT NULL DEFAULT 21,
    margen      REAL,              -- % propio (si falta, el de la categoría)
    precio_fijo REAL,              -- contado con IVA; manda sobre el margen
    stock_inicial REAL,            -- NULL = sin contar
    stock_minimo REAL,
    es_combo    INTEGER NOT NULL DEFAULT 0,
    activo      INTEGER NOT NULL DEFAULT 1,
    creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE UNIQUE INDEX productos_codigo ON productos(codigo) WHERE codigo IS NOT NULL AND activo = 1;

  CREATE TABLE combo_items (
    combo_id    INTEGER NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    producto_id INTEGER NOT NULL REFERENCES productos(id),
    cantidad    REAL NOT NULL DEFAULT 1,
    PRIMARY KEY (combo_id, producto_id)
  );

  CREATE TABLE producto_fotos (
    id          INTEGER PRIMARY KEY,
    producto_id INTEGER NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    archivo     TEXT NOT NULL,
    orden       INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE clientes (
    id            INTEGER PRIMARY KEY,
    nombre        TEXT NOT NULL,
    tipo_doc      TEXT,            -- CUIT, CUIL, DNI
    documento     TEXT,
    condicion_iva TEXT NOT NULL DEFAULT 'CF',  -- RI, MT (monotributo), EX, CF
    domicilio     TEXT,
    localidad     TEXT,
    telefono      TEXT,
    email         TEXT,
    nota          TEXT,
    saldo_inicial REAL NOT NULL DEFAULT 0,
    saldo_inicial_fecha TEXT,
    activo        INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE vehiculos (
    id         INTEGER PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    modelo     TEXT NOT NULL,      -- Ej: Toyota Hilux D/C
    anio       TEXT,
    version    TEXT,
    patente    TEXT,
    color      TEXT,
    nota       TEXT
  );

  CREATE TABLE proveedores (
    id            INTEGER PRIMARY KEY,
    nombre        TEXT NOT NULL,
    fantasia      TEXT,
    cuit          TEXT,
    domicilio     TEXT,
    localidad     TEXT,
    telefono      TEXT,
    nota          TEXT,
    saldo_inicial REAL NOT NULL DEFAULT 0,
    saldo_inicial_fecha TEXT,
    activo        INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE medios_pago (
    id      INTEGER PRIMARY KEY,
    nombre  TEXT NOT NULL,
    cuenta  TEXT NOT NULL,         -- Caja, Banco, Mercado Pago...
    recargo REAL NOT NULL DEFAULT 0,
    activo  INTEGER NOT NULL DEFAULT 1,
    orden   INTEGER NOT NULL DEFAULT 0
  );

  -- Todo movimiento es una operación: stock, cuentas corrientes y caja se calculan de acá.
  CREATE TABLE operaciones (
    id          INTEGER PRIMARY KEY,
    tipo        TEXT NOT NULL CHECK (tipo IN ('venta','presupuesto','compra','cobro','pago','gasto','ingreso',
                  'ajuste_stock','pase','ajuste_caja','ajuste_cliente','ajuste_proveedor')),
    numero      INTEGER,           -- correlativo por tipo
    fecha       TEXT NOT NULL,     -- YYYY-MM-DD
    cliente_id  INTEGER REFERENCES clientes(id),
    proveedor_id INTEGER REFERENCES proveedores(id),
    nombre      TEXT,              -- nombre mostrado (o consumidor final)
    vehiculo    TEXT,
    titulo      TEXT,              -- presupuestos
    modo_precio TEXT CHECK (modo_precio IN ('contado','lista')),
    descuento   REAL NOT NULL DEFAULT 0,
    total       REAL NOT NULL DEFAULT 0,
    son_opciones INTEGER NOT NULL DEFAULT 0,
    estado      TEXT,              -- presupuestos: abierto / vendido / perdido
    presupuesto_id INTEGER REFERENCES operaciones(id),
    comprobante_proveedor TEXT,    -- compras
    rubro       TEXT,              -- gastos / ingresos
    nota        TEXT,
    anulada     INTEGER NOT NULL DEFAULT 0,
    creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE UNIQUE INDEX operaciones_numero ON operaciones(tipo, numero) WHERE numero IS NOT NULL;
  CREATE INDEX operaciones_fecha ON operaciones(fecha);

  CREATE TABLE operacion_items (
    id            INTEGER PRIMARY KEY,
    operacion_id  INTEGER NOT NULL REFERENCES operaciones(id) ON DELETE CASCADE,
    producto_id   INTEGER REFERENCES productos(id),   -- NULL = ítem escrito a mano
    codigo        TEXT,
    descripcion   TEXT NOT NULL,
    cantidad      REAL NOT NULL,
    precio_contado REAL NOT NULL,  -- o costo s/IVA en compras
    precio_unitario REAL NOT NULL, -- lo efectivamente cobrado/pagado
    costo         REAL,
    iva           REAL NOT NULL DEFAULT 21
  );

  CREATE TABLE operacion_pagos (
    id           INTEGER PRIMARY KEY,
    operacion_id INTEGER NOT NULL REFERENCES operaciones(id) ON DELETE CASCADE,
    medio_id     INTEGER REFERENCES medios_pago(id),
    cuenta       TEXT NOT NULL,
    importe      REAL NOT NULL,
    neto         REAL NOT NULL     -- después de la comisión
  );

  -- Facturación electrónica ARCA (WSFEv1)
  CREATE TABLE comprobantes (
    id            INTEGER PRIMARY KEY,
    operacion_id  INTEGER REFERENCES operaciones(id),
    tipo_cbte     INTEGER NOT NULL, -- 1 FA, 6 FB, 3 NCA, 8 NCB, 2 NDA, 7 NDB
    punto_venta   INTEGER NOT NULL,
    numero        INTEGER,
    fecha         TEXT NOT NULL,
    doc_tipo      INTEGER NOT NULL, -- 80 CUIT, 86 CUIL, 96 DNI, 99 sin identificar
    doc_nro       TEXT NOT NULL,
    condicion_iva_receptor INTEGER,
    neto          REAL NOT NULL,
    iva           REAL NOT NULL,
    total         REAL NOT NULL,
    cae           TEXT,
    cae_vto       TEXT,
    estado        TEXT NOT NULL DEFAULT 'pendiente', -- pendiente / aprobado / rechazado
    observaciones TEXT,
    asociado_id   INTEGER REFERENCES comprobantes(id), -- NC/ND sobre una factura
    request       TEXT,
    response      TEXT,
    creado        TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE UNIQUE INDEX comprobantes_numero ON comprobantes(tipo_cbte, punto_venta, numero) WHERE numero IS NOT NULL;
  `,

  /* 2: reglas del asistente (editables desde Ajustes) */ `
  INSERT INTO config (clave, valor) VALUES ('asistente', json_object('reglas', '${REGLAS_ASISTENTE.replaceAll("'", "''")}'));
  `,
  /* 3: listas de precios de proveedores e historial de cambios de precio */ `
  ALTER TABLE productos ADD COLUMN proveedor_id INTEGER REFERENCES proveedores(id);
  ALTER TABLE productos ADD COLUMN codigo_proveedor TEXT;   -- si el proveedor usa otro código
  ALTER TABLE productos ADD COLUMN precio_actualizado TEXT; -- última vez que cambió costo o precio
  -- Cómo leer la lista de cada proveedor: descuento que le hacen al negocio y si los precios traen IVA.
  ALTER TABLE proveedores ADD COLUMN bonificacion REAL NOT NULL DEFAULT 0;
  ALTER TABLE proveedores ADD COLUMN lista_con_iva INTEGER NOT NULL DEFAULT 0;

  CREATE TABLE importaciones (
    id           INTEGER PRIMARY KEY,
    fecha        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    tipo         TEXT NOT NULL,        -- lista / aumento
    archivo      TEXT,
    proveedor_id INTEGER REFERENCES proveedores(id),
    detalle      TEXT,                 -- JSON con las opciones usadas
    creados      INTEGER NOT NULL DEFAULT 0,
    actualizados INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE cambios_precio (
    id             INTEGER PRIMARY KEY,
    importacion_id INTEGER REFERENCES importaciones(id),
    producto_id    INTEGER NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    fecha          TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    costo_antes    REAL,
    costo_despues  REAL,
    fijo_antes     REAL,
    fijo_despues   REAL,
    contado_antes  REAL,
    contado_despues REAL
  );
  CREATE INDEX cambios_precio_producto ON cambios_precio(producto_id, fecha);
  CREATE INDEX productos_codigo_proveedor ON productos(codigo_proveedor);
  `,
  // 4: compras (IVA, actualizar costos) y origen de un cambio de precio en una compra.
  `
  ALTER TABLE operaciones ADD COLUMN con_iva INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE operaciones ADD COLUMN actualizar_costos INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cambios_precio ADD COLUMN operacion_id INTEGER REFERENCES operaciones(id);
  CREATE INDEX operaciones_proveedor ON operaciones(proveedor_id);
  CREATE INDEX operaciones_cliente ON operaciones(cliente_id);
  `
]

