import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const DEFAULT_JWT_SECRET = 'emg-portal-dev-secret-cambia-en-produccion';
const DEFAULT_INTEGRATION_API_KEY = 'emg-integration-dev-key-2026';
const DEFAULT_INTEGRATION_HMAC_SECRET = 'emg-hmac-dev-secret-2026';

export const env = {
  port: Number(process.env.PORT || 8080),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || DEFAULT_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',

  integrationApiKey: process.env.INTEGRATION_API_KEY || DEFAULT_INTEGRATION_API_KEY,
  integrationHmacSecret: process.env.INTEGRATION_HMAC_SECRET || DEFAULT_INTEGRATION_HMAC_SECRET,
  integrationRequireHmac:
    process.env.INTEGRATION_REQUIRE_HMAC !== undefined
      ? String(process.env.INTEGRATION_REQUIRE_HMAC).toLowerCase() === 'true'
      : (process.env.NODE_ENV || 'development') === 'production',

  alertEmailTo: process.env.ALERT_EMAIL_TO || 'jonatan.hidalgo@grupogondi.com',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || process.env.SMTP_USER || 'portal-emg@noreply.local',
  alertCooldownMinutes: Number(process.env.ALERT_COOLDOWN_MINUTES || 15),

  adminInitialPassword: process.env.ADMIN_INITIAL_PASSWORD || '',
  allowSeedDemoUsers:
    process.env.ALLOW_SEED_DEMO_USERS !== undefined
      ? String(process.env.ALLOW_SEED_DEMO_USERS).toLowerCase() === 'true'
      : (process.env.NODE_ENV || 'development') !== 'production',
  disableRateLimit: String(process.env.DISABLE_RATE_LIMIT || 'false').toLowerCase() === 'true',

  storageMode: (process.env.STORAGE_MODE || 'local').toLowerCase() === 'firestore' ? 'firestore' : 'local',
  dataFilePath: path.resolve(process.cwd(), process.env.DATA_FILE_PATH || 'server/data/db.json'),
  localUploadsDir: path.resolve(process.cwd(), process.env.LOCAL_UPLOADS_DIR || 'server/uploads'),

  gcpProjectId: process.env.GCP_PROJECT_ID || '',
  firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || '(default)',

  googleDriveClientId: process.env.GOOGLE_DRIVE_CLIENT_ID || '',
  googleDriveClientSecret: process.env.GOOGLE_DRIVE_CLIENT_SECRET || '',
  googleDriveRefreshToken: process.env.GOOGLE_DRIVE_REFRESH_TOKEN || '',
  googleDriveRootFolderName: process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || 'Portal_Proveedores_EMG',

  googleVisionApiKey: process.env.GOOGLE_VISION_API_KEY || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',

  corsOrigin: process.env.CORS_ORIGIN || '*',
} as const;

/**
 * Validación fail-fast de secretos y CORS al arrancar en producción.
 */
export function validateProductionSecrets(config: {
  nodeEnv: string;
  jwtSecret: string;
  integrationApiKey: string;
  integrationHmacSecret: string;
  corsOrigin: string;
} = env): void {
  if (config.nodeEnv !== 'production') return;

  const problems: string[] = [];
  if (!config.jwtSecret || config.jwtSecret === DEFAULT_JWT_SECRET) {
    problems.push('JWT_SECRET debe definirse con un valor seguro distinto al de desarrollo.');
  }
  if (!config.integrationApiKey || config.integrationApiKey === DEFAULT_INTEGRATION_API_KEY) {
    problems.push('INTEGRATION_API_KEY debe definirse con un valor seguro distinto al de desarrollo.');
  }
  if (!config.integrationHmacSecret || config.integrationHmacSecret === DEFAULT_INTEGRATION_HMAC_SECRET) {
    problems.push('INTEGRATION_HMAC_SECRET debe definirse con un valor seguro distinto al de desarrollo.');
  }
  if (!config.corsOrigin || config.corsOrigin.trim() === '*') {
    problems.push("CORS_ORIGIN no puede ser '*' en producción; especifica los dominios permitidos.");
  }
  if (problems.length > 0) {
    throw new Error(`[AppSec] Configuración insegura en producción:\n- ${problems.join('\n- ')}`);
  }
}
