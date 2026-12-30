# Propuesta Ejecutiva y Arquitectura Técnica — Portal de Proveedores EMG

> **Versión:** 1.0  
> **Fecha:** 2026-12-30  
> **Costo de infraestructura objetivo:** **$0 USD/mes** en capa gratuita (sin webhooks Premium de Power Automate)  
> **Despliegue principal:** Antigravity Apps (Google Cloud Run `.cloud.run` + Cloud Firestore + Firebase Auth)  
> **Almacenamiento documental:** Google Drive personal + sincronización local a `\\ggemg-fs02\evidencias emg\Portal_Proveedores\`

---

## 1. Resumen Ejecutivo

El **Portal de Proveedores EMG** sustituye el flujo manual basado en Google Forms y correos electrónicos dispersos por una plataforma web centralizada, segura y trazable para los fleteros y proveedores de transporte de EMG.

Los objetivos principales son:

1. **Eliminar recapturas y errores humanos** en solicitudes de contrarrecibo (`Solicita_tu_contrarrecibo_Respuestas`), precapturas CFDI 4.0 (`c_facturas`), excedentes (`c_posiciones`), expediente documental (`prov_documentos`) y atención de quejas (`prov_quejas`).
2. **Mantener a Microsoft Access (Tráfico EMG) como centro de ejecuciones y actualizaciones** mediante una API REST protegida (`/api/v1/integration/*`), sin modificar la lógica operativa interna de Access ni depender de conectores Premium de Microsoft Power Automate.
3. **Lograr un costo operativo de $0 USD** en infraestructura base aprovechando:
   - Antigravity Apps sobre Google Cloud Run (`.cloud.run`), Cloud Firestore y Firebase Auth.
   - Google Drive personal para almacenamiento estructurado de evidencias, XML, PDF y expedientes.
   - Un puente PowerShell 5.1 ejecutado desde Access o Tarea Programada de Windows para bajar archivos hacia `\\ggemg-fs02\evidencias emg\Portal_Proveedores\`.
4. **Control estricto de gastos en IA/OCR** (Google Cloud Vision API v1 / Gemini Vision), con interruptor maestro, límite mensual configurable, monitoreo de costo estimado y apagado automático.

---

## 2. Arquitectura General ($0 Costo, Sin Webhooks Premium)

```mermaid
flowchart LR
    subgraph PROVEEDORES["Proveedores / Fleteros"]
        P_WEB["Navegador Web (Portal EMG)"]
    end

    subgraph CLOUD["Antigravity Apps (Google Cloud - Capa Gratuita)"]
        CRUN["Cloud Run (.cloud.run)\nNode.js + Express + React SPA"]
        FS["Cloud Firestore\n(Persistencia Principal)"]
        AUTH["Firebase Auth / JWT\n(Control de Acceso)"]
        VISION["Google Cloud Vision API v1\no Gemini Vision (Opcional)"]
    end

    subgraph STORAGE["Almacenamiento de Archivos"]
        GDRIVE["Google Drive Personal\n/Portal_Proveedores_EMG/..."]
        PA_FREE["Power Automate Free (Opcional)\nTrigger Google Drive -> OneDrive"]
        ONEDRIVE["OneDrive (Evidencias EMG)"]
    end

    subgraph RED_EMG["Red Interna EMG (Sin Webhooks Premium)"]
        ACCESS["Access Tráfico EMG\nmodEMG_PortalBridge.bas"]
        PS["Bridge PowerShell 5.1\nSync_Drive_To_FS02.ps1"]
        FS02["Servidor de Archivos\n\\\\ggemg-fs02\\evidencias emg\\Portal_Proveedores\\"]
    end

    P_WEB -->|"HTTPS"| CRUN
    CRUN --> AUTH
    CRUN --> FS
    CRUN -->|"API Drive v3 (OAuth2)"| GDRIVE
    CRUN -.->|"Solo si OCR habilitado\ny bajo limite mensual"| VISION

    GDRIVE -.->|"Opcional (Plan Free)"| PA_FREE
    PA_FREE -.-> ONEDRIVE

    ACCESS <-->|"REST /api/v1/integration/*\nX-EMG-API-Key + HMAC-SHA256"| CRUN
    ACCESS -->|"Shell / Trigger"| PS
    PS <-->|"pending-fs02 / download / mark-fs02"| CRUN
    PS -->|"Copia automatica"| FS02
    PS -.->|"Copia opcional"| ONEDRIVE
```

### Principios de Diseño

| Principio | Implementación |
|---|---|
| **Cero licencias Premium** | No se usan webhooks HTTP Premium ni conectores de pago de Power Automate. Access consulta y empuja datos vía `MSXML2.ServerXMLHTTP.6.0` (Pull/Push controlado). |
| **Access como fuente de verdad** | El padrón de `Fleteros`, la asignación de contrarrecibos, la autorización de `c_posiciones` y el registro de `prov_quejas` nacen y se consolidan en Access / SharePoint. |
| **Seguridad en capas** | Autenticación de usuarios por JWT/Firebase Auth, RBAC (`provider_admin` / `emg_admin`) y autenticación máquina-a-máquina con `X-EMG-API-Key` + firma `X-EMG-Signature` (HMAC-SHA256). |
| **Resiliencia en archivos** | Todo archivo se sube primero a Google Drive y se encola en `file_registry` con estado pendiente de descarga hacia `\\ggemg-fs02`. El script `Sync_Drive_To_FS02.ps1` descarga, verifica y marca como sincronizado. |
| **Control presupuestal OCR** | El análisis automático de evidencias inicia apagado (`enabled: false`) y cuenta con tope mensual (`monthlyCallLimit`), contador persistido y apagado automático (`autoDisableOnLimit: true`). |

---

## 3. Estructura de Almacenamiento en Google Drive y `\\ggemg-fs02`

Todos los documentos cargados por proveedores siguen una convención determinística que facilita auditorías y evita colisiones:

### Google Drive Personal
```text
/Portal_Proveedores_EMG/
  ├── Evidencias_CR/
  │     └── {IdProveedor}/{YYYY-MM}/Ord_{OC}_Rem_{Remision}_{timestamp}.{ext}
  ├── Facturas_CFDI/
  │     └── {IdProveedor}/{YYYY-MM}/Ord_{OC}_Rem_{Remision}_{timestamp}.{ext}
  ├── Excedentes/
  │     └── {IdProveedor}/{YYYY-MM}/Ord_{OC}_Rem_{Remision}_{timestamp}.{ext}
  ├── Expediente_Proveedor/
  │     └── {IdProveedor}/{YYYY-MM}/Ord_{OC}_Rem_{Remision}_{timestamp}.{ext}
  └── Quejas/
        └── {IdProveedor}/{YYYY-MM}/Ord_{OC}_Rem_{Remision}_{timestamp}.{ext}
```

### Servidor Local `\\ggemg-fs02` (vía `Sync_Drive_To_FS02.ps1`)
```text
\\ggemg-fs02\evidencias emg\Portal_Proveedores\
  └── {entityType}\{supplierId}\{YYYY-MM}\{fileName}
```

> **Nota:** Si se habilita la copia opcional a OneDrive local (`Evidencias EMG`) en `Sync_Drive_To_FS02.ps1`, el archivo se replica en espejo conservando la misma estructura relativa.

---

## 4. Módulos Funcionales del Portal

```mermaid
flowchart TD
    LOGIN["Login / Registro Hibrido\n(Auto-aprobado vs Pendiente vs Rechazado)"] --> ANUN["Modal de Anuncios\n(Confirmacion de lectura requireAck)"]
    ANUN --> DASH["Dashboard\nKPIs + Semaforo Docs + Alerta SLA Quejas"]
    DASH --> EMB["Mis Embarques (Historia Unificada)\nCR + Precaptura CFDI vinculada + Excedentes + Timeline"]
    EMB --> EXP["Expediente Documental\n(SUA, CSF, 32-D, Poliza, Contrato)"]
    EMB --> QUE["Quejas y SLA\n(Causa raiz + Accion correctiva)"]
    DASH --> ADM["Panel Admin EMG\n(Usuarios, OCR Privado, Politicas, Bandejas, FS02)"]
```

### Historia Unificada del Embarque (`GET /api/portal/embarques`)
El portal organiza la operación del proveedor en una sola pantalla base llamada **Mis Embarques (Contrarrecibos y Precaptura)** con una línea de tiempo cronológica (`timeline[]`) por embarque:
1. **Solicitud de Contrarrecibo (`POST /api/portal/cr-requests`):** Campos obligatorios estrictos: **Orden de carga (`ordenCarga` numérica validada contra `ordencargas`)**, **Remisión o Folio de Evidencia (`remisionPrincipal`, flexible: acepta remisiones `82\d{6}` y cualquier folio como `TR-4521`, `OS-9012`, `DEV-334`, `HT-102`)**, **Comentarios (`comentarios`, mín. 3 caracteres)** y **Evidencia adjunta PDF (`evidencia`, `<= 10 MB`)**.
2. **Candados de Padrón `ordencargas` y Anti-duplicados:** Cuando `enforceOcDirectoryLock = true` (activo por defecto), el backend valida contra `ordenes_carga_directory`:
   - `404` si la OC no existe en el padrón vigente.
   - `403` si pertenece a otro proveedor.
   - `400` si la OC está `CANCELADO`.
   - `409` si ya tiene contrarrecibo asignado o ya existe otra solicitud activa/contestada para esa misma OC.
3. **Contrarrecibo Asignado y Bloqueo de Adicionales:** Tráfico EMG asigna el número de contrarrecibo desde Access (`ASIGNADO`). Una vez que el CR está contestado (`ASIGNADO` / con `contrareciboAsignado`), **ya no se permiten cargos adicionales** (`POST /api/portal/surcharges` responde `HTTP 403`).
4. **Precaptura CFDI 4.0 vinculada obligatoriamente (`crRequestId` + `numeroDocumento52`):** Solo se habilita si el embarque tiene un CR asignado (`contrareciboAsignado`). Exige capturar el **No. de documento portal `#52`** (`numeroDocumento52`, formato `/^52\d{6,12}$/`, único por proveedor en precapturas activas) para cruce directo con `EN PORTAL -> Nº documento` en Access. El backend valida además que el **CFDI (XML completo y, con OCR activo, también el PDF)** muestre el número de contrarrecibo asignado.
5. **Excedentes / Adicionales vinculados:** Solo disponibles mientras el embarque está `PENDIENTE` / `EN_REVISION` (no contestado), con evidencia PDF obligatoria y restringidos a `Demoras (ZDE1)`, `Maniobras (ZMA1)` y `Otros (ZOT1)`.

Para soportar miles de solicitudes con buen rendimiento, `GET /api/portal/embarques` ejecuta **filtros y paginación en servidor**:
- **Filtros:** `status` (`ALL | PENDIENTES | CONTESTADOS | RECHAZADOS | SIN_PRECAPTURA | CON_PRECAPTURA`), búsqueda libre (`q`), rango de fechas (`dateFrom`, `dateTo`) y ordenamiento (`sort`: `recent | pending_first | oldest`).
- **Paginación:** `page` (default `1`) y `pageSize` (default `25`, máximo `100`), devolviendo `{ items: EmbarqueResumen[], pagination, counts }`.

### Registro Híbrido Inteligente
1. El proveedor ingresa su `IdProveedor` (de `Fleteros`), nombre, correo y contraseña.
2. El portal valida contra el padrón sincronizado desde Access:
   - **Auto-aprobado (`active`):** `supplierId` activo **y** correo incluido en `authorizedEmails[]` (`prov_correos`).
   - **Pendiente de aprobación (`pending_approval`):** `supplierId` activo, pero el correo no estaba registrado aún; queda en bandeja de `emg_admin`.
   - **Rechazado (`403`):** `supplierId` inexistente o inactivo (`active: false`).

### Catálogo Espejo `c_posiciones` y Restricción para Proveedores
El backend conserva el catálogo completo `C_POSICIONES` de Access / SharePoint para **Admin e Integración Access**, pero **para el proveedor únicamente expone y permite 4 posiciones** (`GET /api/portal/catalogs` → `PROVIDER_POSITIONS`):

| Id | Código | Posición | Auth Default | Permitida al Proveedor |
|---:|---|---|---|---|
| **1** | **`ZFL1`** | **Flete** | Autorizado | **Sí (Precaptura)** |
| 2 | `ZFL2` | Flete (Manual) | Consultar | No (solo Admin/Access) |
| **3** | **`ZDE1`** | **Demoras** | Consultar | **Sí (Precaptura / Excedentes)** |
| 4 | `ZEX1` | Exedente de tarifa | Consultar | No (solo Admin/Access) |
| **5** | **`ZMA1`** | **Maniobras** | Autorizado | **Sí (Precaptura / Excedentes)** |
| **6** | **`ZOT1`** | **Otros** | Consultar | **Sí (Precaptura / Excedentes)** |
| 7 | `ZRE1` | Reparto | Consultar | No (solo Admin/Access) |
| 8 | `ZRT1` | Retorno-Devolucion | Consultar | No (solo Admin/Access) |
| 9 | `ZFL3` | Flete T. Especial | Consultar | No (solo Admin/Access) |
| 10 | `ZDE2` | DemorasT.Especial | Consultar | No (solo Admin/Access) |
| 12 | `ZMA2` | Maniobras T.Especial | Consultar | No (solo Admin/Access) |
| 13 | `ZOT2` | OtrosT.Especial | Consultar | No (solo Admin/Access) |
| 15 | `ZRT2` | Ret-Dev.T.Especial | Consultar | No (solo Admin/Access) |

- En **`POST /api/portal/precapturas`**: solo se aceptan `tipoPosId` en `[1, 3, 5, 6]` (cualquier otro responde `HTTP 400`).
- En **`POST /api/portal/surcharges`** (excedentes): solo se aceptan `tipoPosId` en `[3, 5, 6]` (cualquier otro responde `HTTP 400`).

*(Se conserva la ortografía exacta de Access/SharePoint para garantizar compatibilidad 1:1 en conciliaciones.)*

---

## 5. Plan de Migración en 4 Fases

```mermaid
flowchart LR
    F1["Fase 1\nCoexistencia\nGoogle Form + Portal"] --> F2["Fase 2\nCierre de\nGoogle Form"]
    F2 --> F3["Fase 3\nPrecaptura XML CFDI 4.0\n+ Excedentes"]
    F3 --> F4["Fase 4\nEstandar Obligatorio\nde Pago EMG"]
```

| Fase | Objetivo | Alcance Técnico | Criterio de Salida |
|---|---|---|---|
| **Fase 1: Coexistencia con Google Form** | Validar operación real sin interrumpir la recepción actual de contrarrecibos. | Alta del grupo piloto (ej. Lacus, KLS, Jacs). Sincronización de `Fleteros`, `prov_correos` y `Solicita_tu_contrarrecibo_Respuestas`. Política de documentos en `OPTIONAL`. | 2 semanas continuas sin discrepancias entre Portal, `\\ggemg-fs02` y Access. |
| **Fase 2: Cierre de Google Form** | Unificar la solicitud de contrarrecibos en un solo canal. | Publicación de anuncio con `requireAck: true` anunciando fecha de corte. Desactivación del enlace público del Google Form. Política de documentos en `SOFT_WARNING`. | 100% de solicitudes CR ingresan por el Portal EMG. |
| **Fase 3: Precaptura XML CFDI 4.0 + Excedentes** | Automatizar lectura fiscal y eliminar errores de captura de conceptos. | Activación de `POST /api/portal/precapturas/parse-xml`, validación de UUID duplicado, captura de posiciones `c_posiciones` y flujo de excedentes con evidencia obligatoria. | Proveedores clave envían XML/PDF y excedentes vía portal; tráfico consume `GET /api/v1/integration/precapturas`. |
| **Fase 4: Estándar Obligatorio de Pago** | Consolidar cumplimiento documental y SLA de calidad. | Política de documentos en `MANDATORY`, activación opcional de `blockOnOverdueComplaints: true` y operación regular del OCR dentro del tope mensual autorizado. | Ningún contrarrecibo o precaptura procede sin expediente vigente y sin quejas vencidas críticas. |

---

## 6. Transición de Exigencia Documental

El portal incluye un selector global en **Panel Admin → Control Operativo y Gastos** (`docsEnforcementMode`) que permite escalar la exigencia sin desplegar nuevo código:

```mermaid
stateDiagram-v2
    [*] --> OPTIONAL : Fase 1 (Adopcion inicial)
    OPTIONAL --> SOFT_WARNING : Fase 2 (Aviso previo)
    SOFT_WARNING --> MANDATORY : Fase 4 (Cumplimiento estricto)
    MANDATORY --> SOFT_WARNING : Contingencia operativa
```

| Modo | Comportamiento en el Portal | Cuándo Usarlo |
|---|---|---|
| **`OPTIONAL`** | El proveedor puede solicitar CR y precapturar sin tener expediente cargado. Solo ve el semáforo informativo. | Arranque y pilotos (Fase 1). |
| **`SOFT_WARNING`** | Permite enviar solicitudes, pero muestra un banner de advertencia listando documentos faltantes o por vencer (`SUA_LISTADO`, `SUA_PAGO`, `CSF`, etc.). | Periodo de gracia y aviso formal (Fases 2 y 3). |
| **`MANDATORY`** | **Bloquea** nuevas solicitudes de CR y precapturas si falta alguno de los `requiredDocTypes` o si está `VENCIDO`. | Operación estándar de pago (Fase 4). |

Tipos de documento soportados (`prov_documentos.tipo`):
- `SUA_LISTADO`
- `SUA_PAGO`
- `CSF`
- `OPINION_32D`
- `POLIZA_SEGURO`
- `ACTA_CONTRATO`
- `OTRO`

---

## 7. Privacidad Estricta y Control de Gastos de IA / OCR

> [!IMPORTANT]
> **Privacidad total para el proveedor:** El uso de IA/OCR es **100% invisible** para los proveedores. El motor **viene activado por defecto (`enabled: true`, `autoRejectOnMismatch: true`)** usando `local_heuristic` cuando no hay `GOOGLE_VISION_API_KEY` (o `google_vision_v1` si existe la llave), y **solo es visible y configurable** en **Panel Admin → Control Operativo y Gastos**.
> - Verifica **folios flexibles** en la evidencia PDF (no solo remisiones `82\d{6}`, sino también `TR-4521`, `OS-9012`, `DEV-334`, `HT-102`, etc.).
> - En todas las respuestas de `/api/portal/*` se eliminan `ocrValidation`, `cfdiCrValidation`, `engine` y `detectedRemisiones`.
> - El estatus interno `RECHAZADO_OCR` se traduce a `RECHAZADO` con un `motivoRechazo` en lenguaje operativo neutro (sin mencionar "IA", "OCR", "Vision" ni "Gemini").
> - La validación de que el CFDI muestre el `contrareciboAsignado` se aplica siempre sobre el XML y, cuando el Admin tiene OCR activo, también sobre el PDF mediante `validateCfdiPdfForContrarecibo`.

Para garantizar que la factura de Google Cloud se mantenga en **$0 USD** o estrictamente controlada, el validador de evidencias incorpora una gobernanza completa en `system_settings.ocrValidation`:

```json
{
  "enabled": true,
  "engine": "local_heuristic",
  "autoRejectOnMismatch": true,
  "monthlyCallLimit": 500,
  "monthlyCallsUsed": 0,
  "estimatedCostPerCallUsd": 0.0015,
  "autoDisableOnLimit": true,
  "lastResetMonth": "2026-12"
}
```

### Motores Soportados
1. **`google_vision_v1` (`DOCUMENT_TEXT_DETECTION`)**:
   - Recomendado para producción de bajo costo.
   - Google Cloud Vision ofrece **1,000 unidades gratis/mes** en su capa gratuita; por encima de ese volumen cuesta ~$0.0015 USD por imagen/página.
2. **`gemini_vision` (`gemini-2.0-flash:generateContent`)**:
   - Útil cuando se requiere interpretación semántica avanzada (sellos borrosos, remisiones manuscritas complejas).
3. **`local_heuristic`**:
   - Modo de pruebas locales sin consumo de API key ni red externa.

### Mecanismos de Protección de Presupuesto
- **Apagado por defecto:** `enabled: false` al desplegar en un entorno nuevo.
- **Tope mensual duro (`monthlyCallLimit`):** Por defecto `500` llamadas/mes (dentro del free tier de Vision v1).
- **Apagado automático (`autoDisableOnLimit: true`):** Al alcanzar `monthlyCallsUsed >= monthlyCallLimit`, el backend apaga el motor automáticamente y registra el evento en `audit_logs`, evitando cargos sorpresa.
- **Auto-rechazo inteligente (`autoRejectOnMismatch: true`):** Si el OCR detecta que faltan remisiones declaradas (`82\d{6}`), rechaza la evidencia en el acto con mensaje claro para que el proveedor corrija antes de llegar a Tráfico.
- **Reinicio mensual controlado:** Reinicio automático al cambiar de mes o manual desde el botón **Reiniciar contador** en el Panel Admin (`POST /api/admin/settings/ocr-reset`).

---

## 8. Optimizaciones de Costos de Almacenamiento, Red (Egress) y Firestore

Para asegurar que la operación se mantenga dentro de las capas gratuitas incluso con miles de solicitudes mensuales:

| Capa | Regla Implementada | Beneficio de Costo |
|---|---|---|
| **Carga de archivos** | Validación estricta en frontend y backend: **solo PDF `<= 10 MB`** (magic bytes `%PDF-`) y **XML CFDI `<= 2 MB`** en Precaptura; botón bloqueado (`"Subiendo..."`) anti-duplicado. | Evita archivos pesados, imágenes innecesarias y reenvíos duplicados. |
| **Red / Egress** | **Cero descargas para proveedores:** `/api/portal/*` omite URLs de descarga/vista previa (`evidenceUrl`, `driveWebUrl`, `xmlUrl`, `pdfUrl`, `enlace`). La UI del proveedor muestra solo confirmación de texto, nombre del archivo y folio/ID. | Reduce el tráfico saliente (*egress*) casi a cero. |
| **Base de datos Firestore** | Solo se persisten **metadatos** (nunca archivos Base64). Todas las bandejas del Panel Admin paginan **25 registros por página** (`page` / `pageSize=25`). | Minimiza lecturas/escrituras y espacio en Firestore. |
| **Purga manual Admin** | En **Panel Admin → Sincronización Access / FS02**, el administrador descarga PDFs pendientes (`GET /api/admin/files/:id/download`) y los purga de Drive/nube (`POST /api/admin/files/:id/purge`) marcándolos como **`"Respaldado"`** (`purgedFromCloud: true`). | Libera espacio activo en nube tras respaldar localmente. |
| **Lifecycle automático (Cloud Storage)** | Regla oficial de eliminación automática a los 30 días en [`docs/lifecycle-30d.json`](./lifecycle-30d.json): `gcloud storage buckets update gs://<TU_BUCKET> --lifecycle-file=docs/lifecycle-30d.json`. | Evita acumulación indefinida si se utiliza un bucket de Cloud Storage. |
