import { createApp } from './app';
import { env, validateProductionSecrets } from './config/env';
import { alertService } from './services/alertService';
import { repository } from './storage/repository';

process.on('uncaughtException', (err) => {
  void alertService.notify({
    severity: 'CRITICAL',
    category: 'UNCAUGHT_EXCEPTION',
    title: 'Excepción no controlada en servidor',
    message: err.message,
    details: { stack: err.stack?.slice(0, 600) },
  });
});

process.on('unhandledRejection', (reason) => {
  void alertService.notify({
    severity: 'CRITICAL',
    category: 'UNHANDLED_REJECTION',
    title: 'Promesa rechazada no controlada',
    message: reason instanceof Error ? reason.message : String(reason),
  });
});

async function bootstrap() {
  try {
    validateProductionSecrets();
  } catch (err) {
    await alertService.notify({
      severity: 'CRITICAL',
      category: 'INVALID_PROD_SECRETS',
      title: 'Fallo de validación fail-fast de secretos',
      message: (err as Error).message,
    });
    throw err;
  }
  await repository.init();
  const app = createApp();
  app.listen(env.port, () => {
    console.log(
      `[Portal EMG] Servidor activo en http://localhost:${env.port} (storage=${repository.getMode()})`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[Portal EMG] Error fatal al iniciar:', err);
  process.exit(1);
});
