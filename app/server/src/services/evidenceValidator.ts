import { env } from '../config/env';
import type { EvidenceValidationResult, SystemSettings } from '../types/models';
import { currentYearMonth } from '../utils/security';
import { alertService } from './alertService';

const REMISION_REGEX = /\b82\d{6}\b/g;

function normalizeFolioToken(value: string): string {
  return String(value || '')
    .toUpperCase()
    .replace(/[\s\-_./]+/g, '');
}

function extractRemisionesFromText(text: string): string[] {
  const matches = text.match(REMISION_REGEX) || [];
  return Array.from(new Set(matches));
}

function detectDeclaredFolios(text: string, declaredFolios: string[]): {
  detected: string[];
  missing: string[];
} {
  const remisiones = extractRemisionesFromText(text);
  const textUpper = text.toUpperCase();
  const textNormalized = normalizeFolioToken(text);
  const matchedSet = new Set<string>(remisiones);
  const missing: string[] = [];

  for (const rawFolio of declaredFolios) {
    const folio = String(rawFolio || '').trim();
    if (!folio) continue;
    const folioUpper = folio.toUpperCase();
    const folioNorm = normalizeFolioToken(folio);
    const found =
      remisiones.includes(folio) ||
      textUpper.includes(folioUpper) ||
      (folioNorm.length >= 2 && textNormalized.includes(folioNorm));

    if (found) {
      matchedSet.add(folio);
    } else {
      missing.push(folio);
    }
  }

  return {
    detected: Array.from(matchedSet),
    missing,
  };
}

function normalizeMonthReset(settings: SystemSettings): void {
  const ym = currentYearMonth();
  if (settings.ocrValidation.lastResetMonth !== ym) {
    settings.ocrValidation.lastResetMonth = ym;
    settings.ocrValidation.monthlyCallsUsed = 0;
  }
}

async function runGoogleVisionOcr(buffer: Buffer): Promise<string> {
  if (!env.googleVisionApiKey) {
    throw new Error('GOOGLE_VISION_API_KEY no configurada.');
  }
  const url = `https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(
    env.googleVisionApiKey
  )}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [
        {
          image: { content: buffer.toString('base64') },
          features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
        },
      ],
    }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Google Vision API error (${res.status}): ${txt}`);
  }
  const data = (await res.json()) as any;
  return String(data?.responses?.[0]?.fullTextAnnotation?.text || '');
}

async function runGeminiVision(buffer: Buffer, mimeType: string, declaredRemisiones: string[]): Promise<string> {
  if (!env.geminiApiKey) {
    throw new Error('GEMINI_API_KEY no configurada.');
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
    env.geminiApiKey
  )}`;
  const prompt = `Extrae todos los números de remisión (formato 82XXXXXX de 8 dígitos) visibles en esta evidencia de entrega. Remisiones declaradas por el proveedor: ${declaredRemisiones.join(', ')}. Responde listando los números encontrados.`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType || 'image/jpeg',
                data: buffer.toString('base64'),
              },
            },
          ],
        },
      ],
    }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Gemini Vision API error (${res.status}): ${txt}`);
  }
  const data = (await res.json()) as any;
  return String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
}

function runLocalHeuristic(buffer: Buffer, fileName: string): string {
  // Extrae texto ASCII/UTF-8 legible del buffer (útil para PDFs de texto o pruebas sin API key) + nombre del archivo
  const rawText = buffer.toString('latin1').replace(/[^\x20-\x7E\n\r]/g, ' ');
  return `${fileName}\n${rawText}`;
}

export async function validateCrEvidence(params: {
  settings: SystemSettings;
  declaredRemisiones: string[];
  fileName: string;
  mimeType: string;
  buffer?: Buffer;
}): Promise<{ result: EvidenceValidationResult; settingsMutated: boolean }> {
  const now = new Date().toISOString();
  const { settings, declaredRemisiones, fileName, mimeType, buffer } = params;
  const cleanDeclared = Array.from(
    new Set(declaredRemisiones.map((r) => r.trim()).filter(Boolean))
  );

  normalizeMonthReset(settings);
  const ocr = settings.ocrValidation;

  if (!ocr.enabled) {
    return {
      settingsMutated: false,
      result: {
        executed: false,
        engine: 'disabled',
        status: 'SKIPPED',
        autoRejected: false,
        detectedRemisiones: [],
        declaredRemisiones: cleanDeclared,
        missingRemisiones: [],
        message: 'Validación OCR/IA desactivada en configuración global.',
        checkedAt: now,
      },
    };
  }

  // Control estricto de presupuesto mensual
  if (ocr.monthlyCallLimit > 0 && ocr.monthlyCallsUsed >= ocr.monthlyCallLimit) {
    let settingsMutated = false;
    if (ocr.autoDisableOnLimit) {
      ocr.enabled = false;
      settings.updatedAt = now;
      settingsMutated = true;
    }
    return {
      settingsMutated,
      result: {
        executed: false,
        engine: ocr.engine,
        status: 'LIMIT_REACHED',
        autoRejected: false,
        detectedRemisiones: [],
        declaredRemisiones: cleanDeclared,
        missingRemisiones: [],
        message: `Límite mensual OCR/IA alcanzado (${ocr.monthlyCallsUsed}/${ocr.monthlyCallLimit}). La solicitud pasó sin bloqueo${
          ocr.autoDisableOnLimit ? ' y el motor fue apagado automáticamente' : ''
        }.`,
        checkedAt: now,
      },
    };
  }

  if (!buffer || buffer.length === 0) {
    return {
      settingsMutated: false,
      result: {
        executed: false,
        engine: ocr.engine,
        status: 'WARNING',
        autoRejected: false,
        detectedRemisiones: [],
        declaredRemisiones: cleanDeclared,
        missingRemisiones: cleanDeclared,
        message: 'No se adjuntó archivo de evidencia para inspección OCR.',
        checkedAt: now,
      },
    };
  }

  // Incrementar consumo y auto-apagar si con esta llamada se alcanza el límite
  ocr.monthlyCallsUsed += 1;
  settings.updatedAt = now;
  const hitLimitNow =
    ocr.monthlyCallLimit > 0 &&
    ocr.monthlyCallsUsed >= ocr.monthlyCallLimit &&
    ocr.autoDisableOnLimit;
  if (hitLimitNow) {
    ocr.enabled = false;
    void alertService.notify({
      severity: 'HIGH',
      category: 'OCR_LIMIT_REACHED',
      title: 'Límite mensual OCR/IA alcanzado — motor auto-apagado',
      message: `Se alcanzó el límite mensual de ${ocr.monthlyCallsUsed}/${ocr.monthlyCallLimit} llamadas. El motor OCR se apagó automáticamente para proteger presupuesto.`,
      details: { engine: ocr.engine, used: ocr.monthlyCallsUsed, limit: ocr.monthlyCallLimit },
    });
  }

  try {
    let extractedText = '';
    if (ocr.engine === 'google_vision_v1') {
      extractedText = await runGoogleVisionOcr(buffer);
    } else if (ocr.engine === 'gemini_vision') {
      extractedText = await runGeminiVision(buffer, mimeType, cleanDeclared);
    } else {
      extractedText = runLocalHeuristic(buffer, fileName);
    }

    const { detected: detectedRemisiones, missing: missingRemisiones } = detectDeclaredFolios(
      extractedText,
      cleanDeclared
    );
    const snippet = extractedText.replace(/\s+/g, ' ').trim().slice(0, 220);

    if (missingRemisiones.length > 0 && ocr.autoRejectOnMismatch) {
      return {
        settingsMutated: true,
        result: {
          executed: true,
          engine: ocr.engine,
          status: 'AUTO_REJECTED',
          autoRejected: true,
          detectedRemisiones,
          declaredRemisiones: cleanDeclared,
          missingRemisiones,
          message: `Rechazo automático OCR/IA: no se detectaron las remisiones declaradas [${missingRemisiones.join(
            ', '
          )}] en la evidencia.`,
          extractedTextSnippet: snippet,
          checkedAt: now,
        },
      };
    }

    if (missingRemisiones.length > 0) {
      return {
        settingsMutated: true,
        result: {
          executed: true,
          engine: ocr.engine,
          status: 'WARNING',
          autoRejected: false,
          detectedRemisiones,
          declaredRemisiones: cleanDeclared,
          missingRemisiones,
          message: `Advertencia OCR/IA: no se detectaron [${missingRemisiones.join(
            ', '
          )}], pero auto-rechazo está desactivado.`,
          extractedTextSnippet: snippet,
          checkedAt: now,
        },
      };
    }

    return {
      settingsMutated: true,
      result: {
        executed: true,
        engine: ocr.engine,
        status: 'APPROVED',
        autoRejected: false,
        detectedRemisiones,
        declaredRemisiones: cleanDeclared,
        missingRemisiones: [],
        message: 'Evidencia validada: todas las remisiones declaradas fueron detectadas.',
        extractedTextSnippet: snippet,
        checkedAt: now,
      },
    };
  } catch (err) {
    return {
      settingsMutated: true,
      result: {
        executed: true,
        engine: ocr.engine,
        status: 'ERROR',
        autoRejected: false,
        detectedRemisiones: [],
        declaredRemisiones: cleanDeclared,
        missingRemisiones: [],
        message: `Error al invocar motor ${ocr.engine}: ${(err as Error).message}`,
        checkedAt: now,
      },
    };
  }
}

/**
 * Valida si el PDF de una factura CFDI contiene el número de contrarrecibo asignado
 * usando el motor configurado por Admin (solo si ocrValidation.enabled está activo).
 */
export async function validateCfdiPdfForContrarecibo(params: {
  pdfBuffer?: Buffer;
  fileName: string;
  mimeType?: string;
  expectedContrarecibo: string;
  settings: SystemSettings;
}): Promise<{ matched: boolean; executed: boolean; message: string; settingsMutated: boolean }> {
  const { pdfBuffer, fileName, mimeType, expectedContrarecibo, settings } = params;
  const now = new Date().toISOString();
  normalizeMonthReset(settings);
  const ocr = settings.ocrValidation;

  if (!ocr.enabled) {
    return {
      matched: false,
      executed: false,
      message: 'Validación automática de PDF desactivada por configuración.',
      settingsMutated: false,
    };
  }
  if (!pdfBuffer || pdfBuffer.length === 0) {
    return {
      matched: false,
      executed: false,
      message: 'Sin PDF adjunto para validación.',
      settingsMutated: false,
    };
  }
  if (ocr.monthlyCallLimit > 0 && ocr.monthlyCallsUsed >= ocr.monthlyCallLimit) {
    let settingsMutated = false;
    if (ocr.autoDisableOnLimit) {
      ocr.enabled = false;
      settings.updatedAt = now;
      settingsMutated = true;
    }
    return {
      matched: false,
      executed: false,
      message: `Límite mensual OCR alcanzado (${ocr.monthlyCallsUsed}/${ocr.monthlyCallLimit}).`,
      settingsMutated,
    };
  }

  ocr.monthlyCallsUsed += 1;
  settings.updatedAt = now;
  if (ocr.monthlyCallLimit > 0 && ocr.monthlyCallsUsed >= ocr.monthlyCallLimit && ocr.autoDisableOnLimit) {
    ocr.enabled = false;
  }

  try {
    let extractedText = '';
    if (ocr.engine === 'google_vision_v1') {
      extractedText = await runGoogleVisionOcr(pdfBuffer);
    } else if (ocr.engine === 'gemini_vision') {
      extractedText = await runGeminiVision(pdfBuffer, mimeType || 'application/pdf', [expectedContrarecibo]);
    } else {
      extractedText = runLocalHeuristic(pdfBuffer, fileName);
    }
    const cleanCr = expectedContrarecibo.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const cleanText = extractedText.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const matched = Boolean(cleanCr) && cleanText.includes(cleanCr);
    return {
      matched,
      executed: true,
      message: matched
        ? `CR ${expectedContrarecibo} localizado en PDF.`
        : `CR ${expectedContrarecibo} no localizado en PDF.`,
      settingsMutated: true,
    };
  } catch (err) {
    return {
      matched: false,
      executed: true,
      message: `Error validando PDF (${ocr.engine}): ${(err as Error).message}`,
      settingsMutated: true,
    };
  }
}
