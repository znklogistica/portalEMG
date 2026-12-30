import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { repository } from '../storage/repository';
import { genId } from '../utils/security';

export type AlertSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM';

export interface AlertPayload {
  severity: AlertSeverity;
  category: string;
  title: string;
  message: string;
  details?: Record<string, unknown>;
  forceBypassCooldown?: boolean;
}

export interface AlertResult {
  logged: boolean;
  emailed: boolean;
  skippedByCooldown: boolean;
  alertId: string;
  alertEmailTo: string;
  smtpConfigured: boolean;
}

class AlertService {
  private cooldownMap = new Map<string, number>();

  public isSmtpConfigured(): boolean {
    return Boolean(env.smtpHost && env.smtpUser && env.smtpPass);
  }

  public async notify(payload: AlertPayload): Promise<AlertResult> {
    const key = `${payload.category}::${payload.title}`;
    const cooldownMs = Math.max(1, env.alertCooldownMinutes) * 60 * 1000;
    const nowMs = Date.now();
    const lastSent = this.cooldownMap.get(key) || 0;
    const smtpConfigured = this.isSmtpConfigured();

    if (!payload.forceBypassCooldown && lastSent && nowMs - lastSent < cooldownMs) {
      return {
        logged: false,
        emailed: false,
        skippedByCooldown: true,
        alertId: '',
        alertEmailTo: env.alertEmailTo,
        smtpConfigured,
      };
    }

    this.cooldownMap.set(key, nowMs);
    const alertId = genId('alt');
    const createdAt = new Date().toISOString();

    console.error(
      `[SECURITY_ALERT][${payload.severity}][${payload.category}] ${payload.title}: ${payload.message}`
    );

    // Registrar siempre en audit_logs
    try {
      const db = repository.getState();
      db.auditLogs.unshift({
        id: alertId,
        actorEmail: 'system_alert',
        actorRole: 'system',
        action: `SECURITY_ALERT_${payload.category}`,
        entityType: 'security_alert',
        entityId: alertId,
        details: {
          severity: payload.severity,
          category: payload.category,
          title: payload.title,
          message: payload.message,
          ...(payload.details || {}),
        },
        createdAt,
      });
      if (db.auditLogs.length > 500) db.auditLogs.length = 500;
      await repository.save();
    } catch (err) {
      console.error('[AlertService] No se pudo guardar alerta en audit_logs:', (err as Error).message);
    }

    let emailed = false;
    if (smtpConfigured) {
      try {
        const transporter = nodemailer.createTransport({
          host: env.smtpHost,
          port: env.smtpPort,
          secure: env.smtpSecure,
          auth: {
            user: env.smtpUser,
            pass: env.smtpPass,
          },
        });

        const detailsHtml = payload.details
          ? `<pre style="background:#f1f5f9;padding:12px;border-radius:6px;font-size:12px;">${JSON.stringify(
              payload.details,
              null,
              2
            )}</pre>`
          : '';

        await transporter.sendMail({
          from: env.smtpFrom,
          to: env.alertEmailTo,
          subject: `[Portal EMG][${payload.severity}] ${payload.title}`,
          text: `${payload.title}\nSeveridad: ${payload.severity}\nCategoría: ${payload.category}\nFecha: ${createdAt}\n\n${payload.message}\n\n${
            payload.details ? JSON.stringify(payload.details, null, 2) : ''
          }`,
          html: `<div style="font-family:Arial,sans-serif;color:#0f172a;">
            <h2 style="margin-bottom:4px;">[${payload.severity}] ${payload.title}</h2>
            <p style="color:#475569;margin-top:0;">Categoría: <strong>${payload.category}</strong> · Fecha: ${createdAt}</p>
            <p>${payload.message}</p>
            ${detailsHtml}
            <hr style="border:none;border-top:1px solid #e2e8f0;margin-top:16px;" />
            <p style="font-size:11px;color:#64748b;">Portal de Proveedores EMG · Notificación automática de seguridad y operación.</p>
          </div>`,
        });
        emailed = true;
      } catch (err) {
        console.error('[AlertService] Error enviando correo SMTP:', (err as Error).message);
      }
    }

    return {
      logged: true,
      emailed,
      skippedByCooldown: false,
      alertId,
      alertEmailTo: env.alertEmailTo,
      smtpConfigured,
    };
  }
}

export const alertService = new AlertService();
