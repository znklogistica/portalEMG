# Integración Access Tráfico EMG, Puente PowerShell y Power Automate Free

> **Alcance:** Contratos REST entre `EMG_UnidadesEspera_BaseEditable.accdb` (Access Tráfico EMG), el Portal de Proveedores EMG y la sincronización hacia `\\ggemg-fs02\evidencias emg\Portal_Proveedores\`.  
> **Principio:** **Cero webhooks Premium de Power Automate.** Access actúa como centro de ejecuciones y actualizaciones.

---

## 1. Arquitectura de Integración

```mermaid
sequenceDiagram
    participant ACC as Access Trafico EMG<br/>(modEMG_PortalBridge.bas)
    participant API as Portal EMG<br/>(/api/v1/integration/*)
    participant PS as Sync_Drive_To_FS02.ps1<br/>(PowerShell 5.1)
    participant FS02 as \\ggemg-fs02\evidencias emg\<br/>Portal_Proveedores\

    ACC->>API: POST /suppliers/sync (Fleteros + prov_correos)
    API-->>ACC: 200 OK (resumen sincronizacion)

    ACC->>API: GET /cr-requests?pendingSync=true
    API-->>ACC: Solicitudes CR pendientes
    ACC->>ACC: Inserta en Solicita_tu_contrarrecibo_Respuestas
    ACC->>API: POST /cr-requests/:id/ack (Estatus / CR)

    ACC->>PS: Ejecuta script desde Access (Shell)
    PS->>API: GET /files/pending-fs02
    API-->>PS: Lista de archivos pendientes
    loop Por cada archivo
        PS->>API: GET /files/:id/download
        API-->>PS: Binario del archivo
        PS->>FS02: Guarda en {entityType}\{supplierId}\{YYYY-MM}\
        PS->>API: POST /files/:id/mark-fs02
    end
```

---

## 2. Seguridad y Headers de Integración

Todas las rutas bajo `/api/v1/integration/*` exigen autenticación máquina-a-máquina:

| Header | Obligatorio | Descripción |
|---|---|---|
| `X-EMG-API-Key` | **Sí** | Llave compartida configurada en `.env` (`INTEGRATION_API_KEY`). |
| `X-EMG-Signature` | Condicional | Firma `HMAC-SHA256` en hexadecimal del cuerpo JSON (o cadena vacía para `GET`) usando `INTEGRATION_HMAC_SECRET`. Obligatoria cuando `INTEGRATION_REQUIRE_HMAC=true`. |
| `Content-Type` | En `POST` | `application/json` |

Ejemplo de cálculo de firma:
```text
HMAC-SHA256(secret = INTEGRATION_HMAC_SECRET, message = rawBody) -> hex lowercase
```

---

## 3. Contratos Reales de Access / SharePoint

### 3.1 Padrón de Proveedores (`Fleteros` + `prov_correos`)

- **Endpoint:** `POST /api/v1/integration/suppliers/sync`
- **Origen en Access:** Tablas `Fleteros` y `prov_correos` (correos autorizados por proveedor).
- **Función VBA:** `PORTAL_SyncPadronFleteros()`

**Payload JSON:**
```json
{
  "suppliers": [
    {
      "supplierId": "400002105",
      "name": "LACUS LOGISTICS SA DE CV",
      "commercialName": "Lacus",
      "rfc": "LLO190101ABC",
      "active": true,
      "sinRetencion": false,
      "generaCcp": true,
      "authorizedEmails": [
        "a.gomez@lacuslogistics.com",
        "aux.administrativo@lacuslogistics.com"
      ]
    }
  ]
}
```

| Campo Portal | Campo / Origen en Access |
|---|---|
| `supplierId` | `Fleteros.[Id]` / código SAP (`400002105`, etc.) |
| `name` | `Fleteros.[Nombre]` |
| `commercialName` | `Fleteros.[Nombre Comercial]` |
| `rfc` | `Fleteros.[RFC]` |
| `active` | `Fleteros.[Activo]` (Booleano) |
| `sinRetencion` | `Fleteros.[SinRetencion]` |
| `generaCcp` | `Fleteros.[GeneraCCP]` |
| `authorizedEmails[]` | `prov_correos.[Correo]` agrupado por `id_proveedor` |

---

### 3.1b Padrón de Órdenes de Carga (`ordencargas`)

- **Endpoint:** `POST /api/v1/integration/ordencargas/sync`
- **Origen en Access:** Tabla `ordencargas` (`ID`, `[transp_razsoc:Id Proveedor]`, `estatus`, `contrarecibo`, `fecha_carga`, `[destino:n_destin]`, `placa_trailer`, `tipoUnidad`).
- **Función VBA:** `PORTAL_SyncOrdenesCarga()`
- **Script automático PowerShell (solo lectura vía DAO):** `bridge/Sync_OrdenesCarga_Auto.ps1` (ejecutable desde Tarea Programada de Windows o desde Access).

**Payload JSON:**
```json
{
  "items": [
    {
      "ordenCargaId": "52412",
      "supplierId": "400002105",
      "estatus": "Activado",
      "contrarecibo": "",
      "fechaCarga": "2026-12-28",
      "destino": "MTY",
      "placaTrailer": "12AB3C",
      "tipoUnidad": "CAJA 53"
    }
  ]
}
```

**Candados aplicados en el Portal (`enforceOcDirectoryLock = true` por defecto):**
- `404` si la OC no existe en `ordenes_carga_directory`.
- `403` si pertenece a otro proveedor.
- `400` si `estatus === 'CANCELADO'`.
- `409` si ya tiene `contrarecibo` o ya existe otra solicitud activa/contestada para esa misma OC.
- **Adicionales (`POST /api/portal/surcharges`):** si la solicitud CR asociada ya está `ASIGNADO` / con `contrareciboAsignado`, responde **`HTTP 403`** ("Este contrarrecibo ya fue contestado; no es posible solicitar cargos adicionales.").

---

### 3.2 Solicitudes de Contrarrecibo (`Solicita_tu_contrarrecibo_Respuestas`)

- **Consulta pendientes (Access):** `GET /api/v1/integration/cr-requests?pendingSync=true`
- **Confirmación / actualización (Access):** `POST /api/v1/integration/cr-requests/:id/ack`
- **Funciones VBA:** `PORTAL_ImportarSolicitudesCR()` y `PORTAL_NotificarCRAsignado()`

**Reglas operativas del Portal para proveedores:**
- En `POST /api/portal/cr-requests` son **obligatorios**: `ordenCarga`, `remisionPrincipal`, `comentarios` (`trim().length >= 3`) y `evidencia` adjunta (`HTTP 400` si falta cualquiera).
- La vista unificada de **Mis Embarques** consume `GET /api/portal/embarques` con filtros (`status=ALL|PENDIENTES|CONTESTADOS|RECHAZADOS|SIN_PRECAPTURA|CON_PRECAPTURA`, `q`, `dateFrom`, `dateTo`, `sort=recent|pending_first|oldest`) y paginación en servidor (`page=1`, `pageSize=25|50|100`).
- **Privacidad IA/OCR:** En `/api/portal/*` nunca se exponen `ocrValidation`, `cfdiCrValidation`, `engine` ni `detectedRemisiones`; cualquier `RECHAZADO_OCR` se entrega al proveedor como `RECHAZADO` con `motivoRechazo` neutro (`code: "EVIDENCE_MISMATCH"` en HTTP 422). Los datos técnicos de OCR solo se exponen bajo `/api/admin/*`.

**Mapeo exacto a columnas de `Solicita_tu_contrarrecibo_Respuestas`:**

| Campo JSON (Portal) | Columna Exacta en Access / SharePoint |
|---|---|
| `orderNumber` | `[Numero orden de carga]` |
| `primaryRemision` | `[Numero de remisión]` |
| `additionalRemisiones` | `[Remisiones adicionales (Opcional)]` |
| `emailForCr` | `[correo para tus CR]` |
| `comments` | `[Agrega comentarios]` |
| `evidenceUrl` / `localPath` | `[Evidencia OneDrive]` |
| `status` | `Estatus` |
| `contrareciboAsignado` | `[dbremision:contrarecibo]` |

**Payload de confirmación (`POST /api/v1/integration/cr-requests/:id/ack`):**
```json
{
  "status": "ASIGNADO",
  "contrareciboAsignado": "CR-2026-004512",
  "accessRecordId": "1542",
  "comments": "Contrarrecibo asignado en Access Trafico EMG"
}
```

---

### 3.3 Catálogo `c_posiciones`

Las precapturas y excedentes se concilian contra el catálogo completo `c_posiciones` en Access / Admin, pero **el proveedor solo puede capturar 4 posiciones** (`PROVIDER_POSITIONS` vía `GET /api/portal/catalogs`):
- **Precaptura (`POST /api/portal/precapturas`):** únicamente `1 ZFL1`, `3 ZDE1`, `5 ZMA1`, `6 ZOT1`.
- **Excedentes (`POST /api/portal/surcharges`):** únicamente `3 ZDE1`, `5 ZMA1`, `6 ZOT1`.
- Cualquier `tipoPosId` fuera de la lista (incluidas posiciones especiales) responde `HTTP 400`.

| Id | Código | Posición | Auth Default | Proveedor |
|---:|---|---|---|---|
| **1** | **`ZFL1`** | **Flete** | Autorizado | **Sí (Precaptura)** |
| 2 | `ZFL2` | Flete (Manual) | Consultar | No |
| **3** | **`ZDE1`** | **Demoras** | Consultar | **Sí (Precaptura/Exced.)** |
| 4 | `ZEX1` | Exedente de tarifa | Consultar | No |
| **5** | **`ZMA1`** | **Maniobras** | Autorizado | **Sí (Precaptura/Exced.)** |
| **6** | **`ZOT1`** | **Otros** | Consultar | **Sí (Precaptura/Exced.)** |
| 7 | `ZRE1` | Reparto | Consultar | No |
| 8 | `ZRT1` | Retorno-Devolucion | Consultar | No |
| 9 | `ZFL3` | Flete T. Especial | Consultar | No |
| 10 | `ZDE2` | DemorasT.Especial | Consultar | No |
| 12 | `ZMA2` | Maniobras T.Especial | Consultar | No |
| 13 | `ZOT2` | OtrosT.Especial | Consultar | No |
| 15 | `ZRT2` | Ret-Dev.T.Especial | Consultar | No |

---

### 3.4 Precapturas (`c_facturas`)

- **Consulta (Access):** `GET /api/v1/integration/precapturas`
- **Actualización de estatus (Access):** `POST /api/v1/integration/precapturas/:id/status`
- **Función VBA:** `PORTAL_ConsultarPrecapturas()`

**Reglas de vinculación obligatoria (Portal proveedor `POST /api/portal/precapturas`):**
- Exige `crRequestId` obligatorio, perteneciente al proveedor autenticado y con estatus `ASIGNADO` (`contrareciboAsignado` presente).
- Exige **`numeroDocumento52`** obligatorio (`/^52\d{6,12}$/`, ej. `5200123456`), **único por proveedor** entre precapturas activas (`status !== 'RECHAZADA'`, `HTTP 409` si se duplica; `HTTP 400` si falta o no inicia con `52`). Permite cruce directo con **`EN PORTAL -> Nº documento`** en Access y búsqueda por `q` en `GET /api/portal/embarques`.
- Exige archivo `xml` CFDI 4.0 (y `pdf` cuando aplica).
- Valida que el CFDI muestre el número de contrarrecibo asignado: siempre en el XML (`cfdiContainsContrarecibo`) y, cuando el Admin activa OCR (`ocrValidation.enabled = true`), también en el PDF (`validateCfdiPdfForContrarecibo`). Si no aparece, rechaza con `HTTP 422` sin mencionar IA/OCR al proveedor.
- El detalle técnico `cfdiCrValidation` (`matchedInXml`, `matchedInPdfOcr`, `ocrExecuted`, `expectedContrarecibo`, `checkedAt`, `message`) es **exclusivo de `/api/admin/*`**.

**Payload de actualización (`POST /api/v1/integration/precapturas/:id/status`):**
```json
{
  "status": "CAPTURADA_C_FACTURAS",
  "sapDocument": "5100048219",
  "statusComment": "Integrada correctamente en c_facturas"
}
```

---

### 3.5 Expediente Documental (`prov_documentos`)

- **Consulta:** `GET /api/v1/integration/documents`
- **Confirmación:** `POST /api/v1/integration/documents/:id/ack`

**Campos de `prov_documentos`:**
- `id_proveedor`
- `tipo` (`SUA_LISTADO`, `SUA_PAGO`, `CSF`, `OPINION_32D`, `POLIZA_SEGURO`, `ACTA_CONTRATO`, `OTRO`)
- `archivo`
- `fecha_vigencia`
- `comentario`

**Payload de confirmación (`POST /api/v1/integration/documents/:id/ack`):**
```json
{
  "reviewStatus": "APROBADO",
  "reviewComment": "Validado en Access"
}
```

---

### 3.6 Quejas (`prov_quejas`)

- **Empujar quejas desde Access al Portal:** `POST /api/v1/integration/complaints/sync`
- **Leer respuestas de proveedores:** `GET /api/v1/integration/complaints/responses`
- **Función VBA:** `PORTAL_SyncQuejas()`

**Payload `POST /api/v1/integration/complaints/sync`:**
```json
{
  "complaints": [
    {
      "folio": "QJ-2026-001",
      "id_proveedor": "400002105",
      "nombre_proveedor": "LACUS LOGISTICS SA DE CV",
      "fecha_incidente": "2026-12-20",
      "categoria": "ENTREGA",
      "subtipo_motivo": "RETRASO_CITA",
      "severidad": "ALTA",
      "puntos_penalizacion": 10,
      "id_orden": "OC-99881",
      "contrarecibo": "CR-2026-004100",
      "remision": "82123456",
      "descripcion": "Entrega fuera de ventana pactada.",
      "fecha_compromiso": "2026-12-31",
      "estatus": "ABIERTA",
      "causa_raiz": "",
      "accion_correctiva": ""
    }
  ]
}
```

---

### 3.7 Cola de Archivos hacia `\\ggemg-fs02`

- **Listar pendientes:** `GET /api/v1/integration/files/pending-fs02`
- **Descargar binario:** `GET /api/v1/integration/files/:id/download`
- **Confirmar copia local:** `POST /api/v1/integration/files/:id/mark-fs02`
- **Script ejecutor:** `bridge/Sync_Drive_To_FS02.ps1` (invocable vía `PORTAL_EjecutarSyncFS02()`)

**Payload `POST /api/v1/integration/files/:id/mark-fs02`:**
```json
{
  "fs02Path": "\\\\ggemg-fs02\\evidencias emg\\Portal_Proveedores\\Evidencias_CR\\400002105\\2026-12\\Ord_OC123_Rem_82123456_20261230.pdf",
  "syncedBy": "J.HIDALGO",
  "sizeBytes": 245812
}
```

---

## 4. Puente PowerShell 5.1 (`bridge/Sync_Drive_To_FS02.ps1`)

### Ejemplo de ejecución manual o desde Tarea Programada
```powershell
powershell -NoProfile -ExecutionPolicy Bypass `
  -File "C:\DEVOPS\TEST EDIT\Portal_Proveedores_EMG\bridge\Sync_Drive_To_FS02.ps1" `
  -BaseUrl "https://portal-proveedores-emg.cloud.run" `
  -ApiKey "MI_API_KEY" `
  -HmacSecret "MI_HMAC_SECRET" `
  -DestRoot "\\ggemg-fs02\evidencias emg\Portal_Proveedores" `
  -OneDriveRoot "$env:USERPROFILE\OneDrive\Evidencias EMG\Portal_Proveedores"
```

### Características clave
- Compatible con **Windows PowerShell 5.1** (fuerza TLS 1.2).
- Crea automáticamente la jerarquía `{DestRoot}\{entityType}\{supplierId}\{YYYY-MM}\`.
- Soporta modo simulación (`-DryRun`) sin escribir archivos ni confirmar en API.
- Opcionalmente replica en carpeta local de OneDrive (`-OneDriveRoot`).
- Invocable directamente desde Access mediante `PORTAL_EjecutarSyncFS02()`.

---

## 5. Uso de `bridge/modEMG_PortalBridge.bas` en Access

> **Importante:** Este módulo es una **referencia documentada** para importarse en un entorno de pruebas o en `EMG_UnidadesEspera_BaseEditable.accdb` cuando el administrador lo decida. **No se modifica automáticamente la base `.accdb` productiva.**

### Funciones expuestas
| Función VBA | Acción |
|---|---|
| `PORTAL_SyncPadronFleteros()` | Lee `Fleteros` + `prov_correos` y llama `POST /api/v1/integration/suppliers/sync`. |
| `PORTAL_SyncOrdenesCarga(diasAtras)` | Lee `ordencargas` y llama `POST /api/v1/integration/ordencargas/sync`. |
| `PORTAL_ImportarSolicitudesCR()` | Consulta `GET /api/v1/integration/cr-requests?pendingSync=true` e inserta en `Solicita_tu_contrarrecibo_Respuestas`. |
| `PORTAL_NotificarCRAsignado(portalId, estatus, cr, comentario)` | Confirma asignación en `POST /api/v1/integration/cr-requests/:id/ack`. |
| `PORTAL_SyncQuejas()` | Empuja registros de `prov_quejas` (`POST /complaints/sync`) y consulta respuestas (`GET /complaints/responses`). |
| `PORTAL_ConsultarPrecapturas()` | Consulta `GET /api/v1/integration/precapturas` para revisión e ingreso a `c_facturas`. |
| `PORTAL_EjecutarSyncFS02()` | Ejecuta `bridge/Sync_Drive_To_FS02.ps1` para bajar archivos de Drive/Portal hacia `\\ggemg-fs02`. |

---

## 6. Opción Alternativa Gratuita: Power Automate Free (Sin Premium)

Si se desea mantener una copia espejo en OneDrive corporativo sin usar el parámetro `-OneDriveRoot` del script PowerShell, existe una opción **100% incluida en Microsoft 365 / Power Automate Free**:

```mermaid
flowchart LR
    GD["Google Drive Personal\nTrigger estandar:\nCuando se crea un archivo"] --> OD["OneDrive for Business\nAccion estandar:\nCrear archivo en Evidencias EMG"]
```

- **Conector origen (estándar):** `Google Drive: Cuando se crea un archivo` (carpeta `/Portal_Proveedores_EMG/Evidencias_CR`).
- **Conector destino (estándar):** `OneDrive: Crear archivo` (carpeta `Evidencias EMG`).
- **Ventaja:** No requiere licencia Premium ni conector HTTP.
- **Limitación:** Solo replica archivos hacia OneDrive; la descarga hacia `\\ggemg-fs02` y la actualización de Access siguen realizándose mediante `Sync_Drive_To_FS02.ps1` y `modEMG_PortalBridge.bas`.
