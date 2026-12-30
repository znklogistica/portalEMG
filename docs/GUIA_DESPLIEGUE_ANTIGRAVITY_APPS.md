# Guía de Despliegue — Antigravity Apps (Google Cloud Run + Firestore + Drive)

> **Objetivo:** Publicar el **Portal de Proveedores EMG** en producción con costo base **$0 USD/mes** usando **Antigravity Apps** (Google Cloud Run `.cloud.run`), Cloud Firestore, Firebase Auth y Google Drive API v3.

---

## 1. Arquitectura de Despliegue

```mermaid
flowchart TD
    REPO["Codigo Portal_Proveedores_EMG/app\n(Dockerfile multi-stage)"] --> BUILD["Build Cloud Run\nNode.js 20 + Vite SPA"]
    BUILD --> RUN["Antigravity Apps / Cloud Run\nPORT=8080\n*.cloud.run"]
    RUN --> FS["Cloud Firestore\n(STORAGE_MODE=firestore)"]
    RUN --> FAUTH["Firebase Auth / JWT"]
    RUN --> GD["Google Drive API v3\n(OAuth2 Refresh Token)"]
    RUN -.-> OCR["Google Cloud Vision API v1\no Gemini Vision (Opcional)"]
    LOCAL["Access Trafico EMG\n+ Sync_Drive_To_FS02.ps1"] -->|"HTTPS + API Key + HMAC"| RUN
```

---

## 2. Requisitos Previos

1. Cuenta de Google Cloud con proyecto creado (capa gratuita activa).
2. `gcloud` CLI autenticado (o integración directa de Antigravity Apps).
3. Base de datos **Cloud Firestore** en modo Nativo (`us-central1` o región más cercana).
4. **Google Drive API** habilitada en el proyecto y credenciales OAuth2 (`CLIENT_ID`, `CLIENT_SECRET`, `REFRESH_TOKEN`) con scope `https://www.googleapis.com/auth/drive.file`.
5. Carpeta raíz creada en Google Drive personal: `Portal_Proveedores_EMG` (guardar su `GOOGLE_DRIVE_ROOT_FOLDER_ID`).
6. *(Opcional)* **Cloud Vision API** habilitada solo si se activará OCR (`enabled: true` desde Panel Admin).

---

## 3. Variables de Entorno (`.env` / Secretos Cloud Run)

Basado en `app/.env.example`. En `NODE_ENV=production`, el arranque aplica **fail-fast** (`validateProductionSecrets()`) y aborta si falta cualquiera de los secretos obligatorios o si `CORS_ORIGIN='*'`.

| Variable | Ejemplo / Valor | Descripción |
|---|---|---|
| `PORT` | `8080` | Puerto estándar de Cloud Run. |
| `NODE_ENV` | `production` | Entorno de ejecución (oculta `err.message` en `500` y desactiva cuentas demo). |
| `STORAGE_MODE` | `firestore` | `firestore` en producción (colecciones separadas); `local` para pruebas con `server/data/db.json`. |
| `CORS_ORIGIN` | `https://portal-proveedores-emg.cloud.run` | **Obligatoria en producción.** Lista estricta de orígenes permitidos (prohibido `*`). |
| `JWT_SECRET` | `(cadena aleatoria >= 32 bytes)` | **Obligatoria en producción.** Secreto para firma de tokens JWT. |
| `INTEGRATION_API_KEY` | `(llave segura EMG)` | **Obligatoria en producción.** Validada en tiempo constante (`timingSafeEqual`) en `X-EMG-API-Key`. |
| `INTEGRATION_HMAC_SECRET` | `(secreto HMAC >= 32 bytes)` | **Obligatoria en producción.** Llave para validar `X-EMG-Signature`. |
| `INTEGRATION_REQUIRE_HMAC` | `true` | `true` por defecto en producción; exige firma HMAC-SHA256 en `/api/v1/integration/*` (con protección anti-replay vía `X-EMG-Timestamp`, ventana máx. 5 min). |
| `ALERT_EMAIL_TO` | `jonatan.hidalgo@grupogondi.com` | Destinatario de alertas de seguridad, errores `500`, `429` y fallos críticos. |
| `SMTP_HOST` | `smtp.office365.com` | Servidor SMTP para envío de correos de alerta (`nodemailer`). |
| `SMTP_PORT` | `587` | Puerto SMTP (`587` STARTTLS / `465` SSL). |
| `SMTP_SECURE` | `false` | `true` solo si se usa puerto `465` (TLS implícito). |
| `SMTP_USER` | `(cuenta SMTP)` | Usuario autenticador SMTP. |
| `SMTP_PASS` | `(secreto / app password)` | Contraseña de aplicación SMTP. |
| `SMTP_FROM` | `portal-emg@noreply.local` | Remitente de las alertas por correo. |
| `ALERT_COOLDOWN_MINUTES` | `15` | Minutos de enfriamiento por tipo de alerta para evitar spam. |
| `ADMIN_INITIAL_PASSWORD` | `(contraseña robusta >= 12 chars)` | **Obligatoria en producción** para crear la cuenta inicial `emg_admin`. |
| `ALLOW_SEED_DEMO_USERS` | `false` | Mantener en `false` en producción para no sembrar usuarios demo. |
| `GOOGLE_DRIVE_CLIENT_ID` | `xxx.apps.googleusercontent.com` | OAuth2 Client ID para Drive API v3. |
| `GOOGLE_DRIVE_CLIENT_SECRET` | `xxx` | OAuth2 Client Secret. |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | `1//0g...` | Refresh token con **scope mínimo** `https://www.googleapis.com/auth/drive.file`. |
| `GOOGLE_DRIVE_ROOT_FOLDER_ID` | `1AbCdEf...` | ID de carpeta `/Portal_Proveedores_EMG` en Drive. |
| `GOOGLE_VISION_API_KEY` | `(opcional)` | Solo si se habilita `google_vision_v1`. |
| `GEMINI_API_KEY` | `(opcional)` | Solo si se habilita `gemini_vision`. |
| `GCP_PROJECT_ID` | `emg-portal-proveedores` | Proyecto de Firestore / Cloud Run. |

---

## 4. Construcción y Prueba Local antes de Desplegar

Desde `C:\DEVOPS\TEST EDIT\Portal_Proveedores_EMG\app`:

```powershell
# 1. Instalar dependencias
npm install

# 2. Compilar backend (TypeScript) y frontend (Vite)
npm run build

# 3. Ejecutar pruebas automatizadas
npm test

# 4. Levantar en modo local (STORAGE_MODE=local)
npm start
```

Verificar en navegador o PowerShell:
- `GET http://localhost:8080/api/health` → `{ "status": "ok", ... }`
- `GET http://localhost:8080/` → Carga de la interfaz SPA en español.

---

## 5. Despliegue en Cloud Run (Antigravity Apps)

### Opción A: `gcloud run deploy` desde código fuente (usa `app/Dockerfile`)

```powershell
cd "C:\DEVOPS\TEST EDIT\Portal_Proveedores_EMG\app"

gcloud run deploy portal-proveedores-emg `
  --source . `
  --region us-central1 `
  --platform managed `
  --allow-unauthenticated `
  --port 8080 `
  --min-instances 0 `
  --max-instances 3 `
  --memory 512Mi `
  --set-env-vars "NODE_ENV=production,STORAGE_MODE=firestore,INTEGRATION_REQUIRE_HMAC=true"
```

> **Tip de costo $0:** `--min-instances 0` garantiza que el servicio escale a cero cuando no hay tráfico, aprovechando íntegramente el tier gratuito mensual de Cloud Run (2 millones de solicitudes/mes).

### Opción B: Publicación con Antigravity Apps
1. Seleccionar el directorio `Portal_Proveedores_EMG/app` en Antigravity Apps.
2. Confirmar que el `Dockerfile` multi-stage construye `server/dist` y `client/dist`.
3. Registrar los secretos (`JWT_SECRET`, `INTEGRATION_API_KEY`, `INTEGRATION_HMAC_SECRET`, credenciales de Google Drive).
4. Obtener la URL pública generada (`https://<app>.cloud.run`) y registrarla en:
   - `bridge/modEMG_PortalBridge.bas` (`PORTAL_BASE_URL`)
   - Parámetro `-BaseUrl` de `bridge/Sync_Drive_To_FS02.ps1`

---

## 6. Configuración Post-Despliegue y Control de Gastos

1. **Cambiar credenciales demo inmediatamente** antes de abrir a proveedores reales.
2. En **Panel Admin → Control Operativo y Gastos**:
   - Iniciar con `docsEnforcementMode = OPTIONAL` (Fase 1).
   - Confirmar `ocrValidation.enabled = false` mientras se valida el flujo operativo.
   - Si se activa `google_vision_v1`, mantener `monthlyCallLimit <= 500` y `autoDisableOnLimit = true` para no exceder las 1,000 llamadas gratuitas mensuales.
3. **Política de optimización de costos de almacenamiento, red y Firestore:**
   - **Validación estricta de archivos:** Frontend y backend aceptan **únicamente PDF (`<= 10 MB`, validación de magic bytes `%PDF-`)** para evidencias CR, excedentes, expediente, quejas y PDF de factura; el único otro formato permitido es **XML CFDI (`<= 2 MB`)** en el campo `xml` de Precaptura. El botón de envío se deshabilita (`"Subiendo..."`) para evitar cargas duplicadas.
   - **Cero egress para proveedores:** La interfaz del proveedor **no incluye visores `<iframe>` ni botones/enlaces de descarga** (`evidenceUrl`, `driveWebUrl`, `xmlUrl`, `pdfUrl`, `enlace` se omiten de `/api/portal/*`); únicamente muestra confirmación de texto, nombre del archivo y folio/ID.
   - **Firestore ligero:** Se almacenan exclusivamente **metadatos** (nunca binarios ni cadenas Base64). Las bandejas del panel Admin usan paginación de **25 registros por página** (`page=1&pageSize=25`).
   - **Respaldo y purga manual desde Admin:** En **Panel Admin → Sincronización Access / FS02**, el administrador puede filtrar archivos `PENDIENTE | RESPALDADO`, descargar el PDF (`GET /api/admin/files/:id/download`) y ejecutar la eliminación en nube (`POST /api/admin/files/:id/purge`) para marcarlo como **`"Respaldado"`** (`purgedFromCloud: true`).
4. **Regla automática de ciclo de vida (30 días) si se usa Cloud Storage:**
   Aplicar la regla incluida en [`docs/lifecycle-30d.json`](./lifecycle-30d.json) para eliminar automáticamente objetos con más de 30 días de antigüedad:
   ```powershell
   gcloud storage buckets update gs://<TU_BUCKET> --lifecycle-file=docs/lifecycle-30d.json
   ```
5. En **Google Cloud Console → Facturación → Presupuestos y alertas**:
   - Configurar un presupuesto de **$5 USD/mes** con alertas al 50%, 90% y 100%.
6. Ejecutar el primer `PORTAL_SyncPadronFleteros()` desde Access para poblar `Fleteros` + `prov_correos`.
7. Programar `Sync_Drive_To_FS02.ps1` en el **Programador de tareas de Windows** (por ejemplo, cada 15 minutos) o ejecutarlo bajo demanda desde Access con `PORTAL_EjecutarSyncFS02()`.

---

## 7. Endurecimiento de Seguridad (AppSec) y Reglas Deny-All

- **Reglas de acceso directo cerradas (*deny-all*):** Publicar [`firestore.rules`](../firestore.rules) y [`storage.rules`](../storage.rules) en Firebase/GCP para bloquear cualquier lectura o escritura directa desde navegador/móvil. Todo acceso pasa exclusivamente por el backend Cloud Run con credenciales IAM de la cuenta de servicio.
- **Contenedor sin privilegios:** El `Dockerfile` ejecuta la aplicación bajo `USER node` (`chown -R node:node /app`).
- **Cabeceras HTTP seguras (`helmet`):** Desactiva `x-powered-by`, habilita `HSTS`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` y CSP compatible con la SPA Vite/React.
- **Rate limiting (`express-rate-limit`):**
  - `/api/auth/login` y `/api/auth/register`: máx. `15 req / 15 min` (alerta al disparar `429`).
  - `POST /api/portal/*` (subidas): máx. **`30 req / hora`** (alerta al disparar `429`).
  - Global `/api/*`: máx. `300 req / 15 min`.
- **Alertas de seguridad y errores por correo (`alertService` → `jonatan.hidalgo@grupogondi.com`):**
  - Todas las alertas críticas/altas/medias se registran en `audit_logs` (`entityType: 'security_alert'`) y, con SMTP configurado, se envían vía `nodemailer` a `ALERT_EMAIL_TO` con cooldown (`ALERT_COOLDOWN_MINUTES`).
  - Eventos cubiertos: `validateProductionSecrets()`, `uncaughtException`/`unhandledRejection`, errores `500`, `429` de rate limit, API Key/HMAC/timestamp inválidos en `/api/v1/integration/*`, auto-apagado de OCR por tope mensual y fallos de Google Drive API o purga.
  - Verificable desde **Panel Admin → Alertas de Seguridad** (`GET /api/admin/alerts` y `POST /api/admin/alerts/test`).
- **Validaciones adicionales de seguridad:**
  - **Política de contraseñas en registro:** mínimo **10 caracteres**, incluyendo al menos una mayúscula, una minúscula y un número (`/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,}$/`).
  - **Anti-enumeración en registro:** `HTTP 403` neutro idéntico tanto para `supplierId` inexistente como inactivo.
  - **MIME estricto en PDFs:** solo `application/pdf` (se rechaza `application/octet-stream`), extensión `.pdf`, magic bytes `%PDF-` y `<= 10 MB`.
  - **Anti-replay en integración:** `INTEGRATION_REQUIRE_HMAC=true` por defecto en producción; si se envía `X-EMG-Timestamp`, se rechaza `401` si difiere más de 5 minutos.
- **Validación de producción y Google Drive:**
  - Usar siempre el **scope mínimo** `https://www.googleapis.com/auth/drive.file` en el Refresh Token de Drive.
  - Los botones y credenciales demo del frontend se eliminan automáticamente del bundle de producción (`import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO === 'true'`).

---

## 8. Checklist de Verificación en Producción

- [ ] `GET https://<app>.cloud.run/api/health` responde `200 OK`.
- [ ] Login admin y login proveedor funcionan correctamente.
- [ ] Subida de evidencia crea archivo en `/Portal_Proveedores_EMG/{entityFolder}/{supplierId}/{YYYY-MM}/`.
- [ ] `GET /api/v1/integration/files/pending-fs02` rechaza llamadas sin `X-EMG-API-Key` (`401`).
- [ ] `Sync_Drive_To_FS02.ps1` descarga a `\\ggemg-fs02\evidencias emg\Portal_Proveedores\` y marca `mark-fs02`.
- [ ] Presupuesto de facturación GCP configurado y `autoDisableOnLimit = true` activo.
