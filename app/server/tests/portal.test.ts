import assert from 'assert';
import fs from 'fs';
import http from 'http';
import path from 'path';

const tempDbPath = path.resolve(process.cwd(), 'server/tests/.tmp-portal-test-db.json');
const tempUploadsDir = path.resolve(process.cwd(), 'server/tests/.tmp-uploads');
process.env.DATA_FILE_PATH = tempDbPath;
process.env.LOCAL_UPLOADS_DIR = tempUploadsDir;
process.env.STORAGE_MODE = 'local';

import { createApp } from '../src/app';
import { env, validateProductionSecrets } from '../src/config/env';
import { repository } from '../src/storage/repository';

const SAMPLE_CFDI_WITHOUT_CR = `<?xml version="1.0" encoding="utf-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Serie="F" Folio="1055" Fecha="2026-12-20T10:30:00" SubTotal="10000.00" Moneda="MXN" Total="11200.00" MetodoPago="PPD">
  <cfdi:Emisor Rfc="TLA180412AB1" Nombre="TRANSPORTES LACUS SA DE CV" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="EMG990101XYZ" Nombre="EMPRESAS EMG SA DE CV" UsoCFDI="G03"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="78101800" Cantidad="1" Descripcion="Servicio de flete terrestre OC 52411" ValorUnitario="10000.00" Importe="10000.00"/>
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="1600.00" TotalImpuestosRetenidos="400.00">
    <cfdi:Retenciones>
      <cfdi:Retencion Impuesto="002" Importe="400.00"/>
    </cfdi:Retenciones>
    <cfdi:Traslados>
      <cfdi:Traslado Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="1600.00"/>
    </cfdi:Traslados>
  </cfdi:Impuestos>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="A1B2C3D4-E5F6-4789-8012-3456789ABCDE" FechaTimbrado="2026-12-20T10:31:00"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;

const SAMPLE_CFDI_WITH_CR = SAMPLE_CFDI_WITHOUT_CR.replace('OC 52411', 'OC 52411 CR 1892450');

function makePdfBlob(text: string): Blob {
  return new Blob([`%PDF-1.4\n${text}\n%%EOF`], { type: 'application/pdf' });
}

function futureDate(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function assertNoOcrLeak(payload: unknown, label: string) {
  const json = JSON.stringify(payload);
  for (const forbidden of [
    'ocrValidation',
    'cfdiCrValidation',
    'detectedRemisiones',
    'RECHAZADO_OCR',
    'ocrEnabled',
    'google_vision',
    'gemini_vision',
    'Gemini',
  ]) {
    assert.ok(!json.includes(forbidden), `[${label}] Fuga de privacidad detectada: '${forbidden}'`);
  }
}

function assertNoDownloadUrls(payload: unknown, label: string) {
  const json = JSON.stringify(payload);
  for (const forbidden of ['evidenceUrl', 'driveWebUrl', 'xmlUrl', 'pdfUrl', 'driveUrl', '"enlace"']) {
    assert.ok(!json.includes(forbidden), `[${label}] Fuga de URL de descarga: '${forbidden}'`);
  }
}

async function runTests() {
  if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
  if (fs.existsSync(tempUploadsDir)) fs.rmSync(tempUploadsDir, { recursive: true, force: true });

  await repository.init();
  await repository.resetWithSeed();

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  let passed = 0;
  async function step(name: string, fn: () => Promise<void>) {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  }

  try {
    console.log('Iniciando suite de pruebas Portal Proveedores EMG (Ronda 4)...');

    await step('GET /api/health + cabeceras AppSec (helmet, nosniff, DENY, sin x-powered-by, rate limit)', async () => {
      const r = await fetch(`${baseUrl}/api/health`);
      assert.strictEqual(r.status, 200);
      assert.strictEqual(((await r.json()) as any).status, 'ok');
      assert.strictEqual(r.headers.get('x-powered-by'), null);
      assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
      assert.strictEqual(r.headers.get('x-frame-options'), 'DENY');
      assert.ok(r.headers.get('ratelimit-limit') || r.headers.get('x-ratelimit-limit'));
    });

    await step('AppSec validateProductionSecrets fail-fast', async () => {
      assert.throws(() =>
        validateProductionSecrets({
          nodeEnv: 'production',
          jwtSecret: 'emg-portal-dev-secret-cambia-en-produccion',
          integrationApiKey: 'emg-integration-dev-key-2026',
          integrationHmacSecret: 'emg-hmac-dev-secret-2026',
          corsOrigin: '*',
        })
      );
      assert.doesNotThrow(() =>
        validateProductionSecrets({
          nodeEnv: 'production',
          jwtSecret: 'real-strong-jwt-secret-2026-xyz',
          integrationApiKey: 'real-integration-key-2026-xyz',
          integrationHmacSecret: 'real-hmac-secret-2026-xyz',
          corsOrigin: 'https://proveedores.emg.com.mx',
        })
      );
    });

    let adminToken = '';
    let providerToken = '';
    await step('Login admin y proveedor semilla + OCR ON por defecto', async () => {
      const ra = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@emg.local', password: 'AdminEMG2026!' }),
      });
      assert.strictEqual(ra.status, 200);
      adminToken = ((await ra.json()) as any).token;

      const s: any = await (
        await fetch(`${baseUrl}/api/admin/settings`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).json();
      assert.strictEqual(s.ocrValidation.enabled, true);
      assert.strictEqual(s.enforceOcDirectoryLock, true);

      const rp = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a.gomez@lacuslogistics.com', password: 'Proveedor2026!' }),
      });
      assert.strictEqual(rp.status, 200);
      providerToken = ((await rp.json()) as any).token;
    });

    await step('GET /api/portal/ordenes-carga devuelve solo OCs activas libres del proveedor', async () => {
      const r = await fetch(`${baseUrl}/api/portal/ordenes-carga`, {
        headers: { Authorization: `Bearer ${providerToken}` },
      });
      assert.strictEqual(r.status, 200);
      const ids = ((await r.json()) as any).items.map((o: any) => o.ordenCargaId).sort();
      assert.deepStrictEqual(ids, ['52412', '52413', '52414']);
    });

    await step('Candados padrón ordencargas en POST /api/portal/cr-requests (404/403/400/409)', async () => {
      const sendCr = async (oc: string, rem = '82011111', pdfText = '82011111') => {
        const fd = new FormData();
        fd.append('ordenCarga', oc);
        fd.append('remisionPrincipal', rem);
        fd.append('comentarios', 'Entrega completa sin incidentes');
        fd.append('evidence', makePdfBlob(pdfText), 'evidencia.pdf');
        return fetch(`${baseUrl}/api/portal/cr-requests`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${providerToken}` },
          body: fd,
        });
      };

      assert.strictEqual((await sendCr('99999')).status, 404); // Inexistente
      assert.strictEqual((await sendCr('52999')).status, 403); // Otro proveedor (KLS)
      assert.strictEqual((await sendCr('52415')).status, 400); // Cancelada
      assert.strictEqual((await sendCr('52410')).status, 409); // Duplicada (cr_seed_001 PENDIENTE)
      assert.strictEqual((await sendCr('52411')).status, 409); // Ya tiene CR 1892450
    });

    await step('OCR ON por defecto + folios flexibles (OS-9012) en OC libre 52412', async () => {
      // Sin folio OS-9012 en el PDF -> 422 sanitizado (sin IA/OCR)
      const fdBad = new FormData();
      fdBad.append('ordenCarga', '52412');
      fdBad.append('remisionPrincipal', 'OS-9012');
      fdBad.append('comentarios', 'Entrega servicio especial con folio');
      fdBad.append('evidence', makePdfBlob('Documento sin folio valido'), 'sin_folio.pdf');
      const rBad = await fetch(`${baseUrl}/api/portal/cr-requests`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${providerToken}` },
        body: fdBad,
      });
      assert.strictEqual(rBad.status, 422);
      const badBody: any = await rBad.json();
      assert.strictEqual(badBody.code, 'EVIDENCE_MISMATCH');
      assertNoOcrLeak(badBody, 'cr-422-flex-folio');
      assertNoDownloadUrls(badBody, 'cr-422-flex-folio');

      // Con folio OS-9012 dentro del PDF -> 201
      const fdOk = new FormData();
      fdOk.append('ordenCarga', '52412');
      fdOk.append('remisionPrincipal', 'OS-9012');
      fdOk.append('comentarios', 'Entrega servicio especial con folio');
      fdOk.append('evidence', makePdfBlob('Evidencia firmada folio OS-9012'), 'con_folio.pdf');
      const rOk = await fetch(`${baseUrl}/api/portal/cr-requests`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${providerToken}` },
        body: fdOk,
      });
      assert.strictEqual(rOk.status, 201);
      const okBody: any = await rOk.json();
      assert.match(okBody.item.evidenceFileName, /_[0-9a-f]{6}\.pdf$/);
      assertNoOcrLeak(okBody, 'cr-201-flex-folio');
      assertNoDownloadUrls(okBody, 'cr-201-flex-folio');
    });

    await step('Bloqueo de adicionales en CR ya contestado (403) y permitido en pendiente (201)', async () => {
      // CR contestado (cr_seed_002 / 1892450 / 52411) -> 403
      const fdBlocked = new FormData();
      fdBlocked.append('crRequestId', 'cr_seed_002');
      fdBlocked.append('contrarecibo', '1892450');
      fdBlocked.append('ordenCarga', '52411');
      fdBlocked.append('remision', '82044810');
      fdBlocked.append('tipoPosId', '3');
      fdBlocked.append('montoSolicitado', '850');
      fdBlocked.append('justificacion', 'Demora tardía sobre CR contestado.');
      fdBlocked.append('evidence', makePdfBlob('Evidencia demora'), 'demora.pdf');
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/surcharges`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdBlocked,
          })
        ).status,
        403
      );

      // CR pendiente (cr_seed_001 / 52410) -> 201
      const fdOk = new FormData();
      fdOk.append('crRequestId', 'cr_seed_001');
      fdOk.append('ordenCarga', '52410');
      fdOk.append('remision', '82045123');
      fdOk.append('tipoPosId', '3');
      fdOk.append('montoSolicitado', '850');
      fdOk.append('justificacion', 'Demora de 5 horas antes de asignación de CR.');
      fdOk.append('evidence', makePdfBlob('Evidencia demora 82045123'), 'demora_ok.pdf');
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/surcharges`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdOk,
          })
        ).status,
        201
      );
    });

    await step('Catálogo proveedor [1,3,5,6], excedentes [3,5,6] y validación .jpg / >10 MB', async () => {
      const cat: any = await (
        await fetch(`${baseUrl}/api/portal/catalogs`, {
          headers: { Authorization: `Bearer ${providerToken}` },
        })
      ).json();
      assert.deepStrictEqual(cat.positions.map((p: any) => p.id).sort((a: number, b: number) => a - b), [1, 3, 5, 6]);
      assert.deepStrictEqual(
        cat.surchargePositions.map((p: any) => p.id).sort((a: number, b: number) => a - b),
        [3, 5, 6]
      );

      const fdJpg = new FormData();
      fdJpg.append('ordenCarga', '52413');
      fdJpg.append('remisionPrincipal', 'TR-4521');
      fdJpg.append('comentarios', 'Prueba rechazo jpg');
      fdJpg.append('evidence', new Blob(['fakejpg'], { type: 'image/jpeg' }), 'ev.jpg');
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/cr-requests`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdJpg,
          })
        ).status,
        400
      );

      const bigBuf = Buffer.alloc(10 * 1024 * 1024 + 1024, 0x41);
      Buffer.from('%PDF-1.4\n').copy(bigBuf, 0);
      const fdBig = new FormData();
      fdBig.append('ordenCarga', '52413');
      fdBig.append('remisionPrincipal', 'TR-4521');
      fdBig.append('comentarios', 'Prueba rechazo > 10 MB');
      fdBig.append('evidence', new Blob([bigBuf], { type: 'application/pdf' }), 'gigante.pdf');
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/cr-requests`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdBig,
          })
        ).status,
        400
      );
    });

    await step('CFDI 4.0 vinculación CR + numeroDocumento52 (400/201/409) + validación CR + UUID', async () => {
      // Sin numeroDocumento52 -> 400
      const fdNo52 = new FormData();
      fdNo52.append('crRequestId', 'cr_seed_002');
      fdNo52.append('xml', new Blob([SAMPLE_CFDI_WITH_CR], { type: 'application/xml' }), 'f.xml');
      fdNo52.append('posiciones', JSON.stringify([{ tipoPosId: 1, cantidad: 1, importe: 10000 }]));
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/precapturas`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdNo52,
          })
        ).status,
        400
      );

      // numeroDocumento52 inválido (no inicia con 52) -> 400
      const fdBad52 = new FormData();
      fdBad52.append('crRequestId', 'cr_seed_002');
      fdBad52.append('numeroDocumento52', '5100123456');
      fdBad52.append('xml', new Blob([SAMPLE_CFDI_WITH_CR], { type: 'application/xml' }), 'f.xml');
      fdBad52.append('posiciones', JSON.stringify([{ tipoPosId: 1, cantidad: 1, importe: 10000 }]));
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/precapturas`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdBad52,
          })
        ).status,
        400
      );

      // Sin CR en XML -> 422
      const fdNoCrText = new FormData();
      fdNoCrText.append('crRequestId', 'cr_seed_002');
      fdNoCrText.append('numeroDocumento52', '5200123456');
      fdNoCrText.append('xml', new Blob([SAMPLE_CFDI_WITHOUT_CR], { type: 'application/xml' }), 'f.xml');
      fdNoCrText.append('posiciones', JSON.stringify([{ tipoPosId: 1, cantidad: 1, importe: 10000 }]));
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/precapturas`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdNoCrText,
          })
        ).status,
        422
      );

      // Válido -> 201
      const fdOk = new FormData();
      fdOk.append('crRequestId', 'cr_seed_002');
      fdOk.append('numeroDocumento52', '5200123456');
      fdOk.append('xml', new Blob([SAMPLE_CFDI_WITH_CR], { type: 'application/xml' }), 'f_ok.xml');
      fdOk.append('pdf', makePdfBlob('Factura 1055 CR 1892450'), 'f_ok.pdf');
      fdOk.append('posiciones', JSON.stringify([{ tipoPosId: 1, cantidad: 1, importe: 10000 }]));
      const rOk = await fetch(`${baseUrl}/api/portal/precapturas`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${providerToken}` },
        body: fdOk,
      });
      assert.strictEqual(rOk.status, 201);
      const okData: any = await rOk.json();
      assert.strictEqual(okData.item.numeroDocumento52, '5200123456');
      assertNoOcrLeak(okData, 'precaptura-created');
      assertNoDownloadUrls(okData, 'precaptura-created');

      // Duplicado numeroDocumento52 (con UUID distinto) -> 409
      const xmlDiffUuid = SAMPLE_CFDI_WITH_CR.replace(
        'A1B2C3D4-E5F6-4789-8012-3456789ABCDE',
        'FFFFFFFF-E5F6-4789-8012-3456789ABCDE'
      );
      const fdDup52 = new FormData();
      fdDup52.append('crRequestId', 'cr_seed_002');
      fdDup52.append('numeroDocumento52', '5200123456');
      fdDup52.append('xml', new Blob([xmlDiffUuid], { type: 'application/xml' }), 'f_dup52.xml');
      fdDup52.append('posiciones', JSON.stringify([{ tipoPosId: 1, cantidad: 1, importe: 10000 }]));
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/precapturas`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdDup52,
          })
        ).status,
        409
      );

      // Duplicado UUID (con #52 distinto) -> 409
      const fdDupUuid = new FormData();
      fdDupUuid.append('crRequestId', 'cr_seed_002');
      fdDupUuid.append('numeroDocumento52', '5200999999');
      fdDupUuid.append('xml', new Blob([SAMPLE_CFDI_WITH_CR], { type: 'application/xml' }), 'f_dupuuid.xml');
      fdDupUuid.append('posiciones', JSON.stringify([{ tipoPosId: 1, cantidad: 1, importe: 10000 }]));
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/precapturas`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdDupUuid,
          })
        ).status,
        409
      );

      // Buscable en /api/portal/embarques?q=5200123456
      const emb52: any = await (
        await fetch(`${baseUrl}/api/portal/embarques?q=5200123456`, {
          headers: { Authorization: `Bearer ${providerToken}` },
        })
      ).json();
      assert.strictEqual(emb52.items.length, 1);
      assert.strictEqual(emb52.items[0].precapturas[0].numeroDocumento52, '5200123456');

      // Presente en /api/admin/precapturas y /api/v1/integration/precapturas
      const adminPrecs: any = await (
        await fetch(`${baseUrl}/api/admin/precapturas?page=1&pageSize=25`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).json();
      assert.strictEqual(adminPrecs.items[0].numeroDocumento52, '5200123456');

      const intPrecs: any = await (
        await fetch(`${baseUrl}/api/v1/integration/precapturas`, {
          headers: { 'X-EMG-API-Key': env.integrationApiKey },
        })
      ).json();
      assert.strictEqual(intPrecs.items[0].numeroDocumento52, '5200123456');
    });

    await step('GET /api/portal/embarques sanitizado + Admin paginación & purge', async () => {
      const emb: any = await (
        await fetch(`${baseUrl}/api/portal/embarques?status=ALL&page=1&pageSize=25`, {
          headers: { Authorization: `Bearer ${providerToken}` },
        })
      ).json();
      assertNoOcrLeak(emb, 'embarques');
      assertNoDownloadUrls(emb, 'embarques');

      const filesData: any = await (
        await fetch(`${baseUrl}/api/admin/files?page=1&pageSize=25&status=PENDIENTE`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).json();
      assert.ok(filesData.items.length > 0);
      const targetId = filesData.items[0].id;
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/admin/files/${targetId}/download`, {
            headers: { Authorization: `Bearer ${adminToken}` },
          })
        ).status,
        200
      );
      const purged: any = await (
        await fetch(`${baseUrl}/api/admin/files/${targetId}/purge`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).json();
      assert.strictEqual(purged.item.backupStatus, 'RESPALDADO');
      assert.strictEqual(purged.item.purgedFromCloud, true);
    });

    await step('Expediente documental MANDATORY con OC libre 52413', async () => {
      await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ docsEnforcementMode: 'MANDATORY' }),
      });

      const fdBlocked = new FormData();
      fdBlocked.append('ordenCarga', '52413');
      fdBlocked.append('remisionPrincipal', 'TR-4521');
      fdBlocked.append('comentarios', 'Solicitud prueba candado docs');
      fdBlocked.append('evidence', makePdfBlob('Folio TR-4521 firmado'), 'ev_52413.pdf');
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/cr-requests`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdBlocked,
          })
        ).status,
        403
      );

      for (const tipo of ['SUA_LISTADO', 'SUA_PAGO', 'CSF']) {
        const fdDoc = new FormData();
        fdDoc.append('tipo', tipo);
        fdDoc.append('fechaVigencia', futureDate(30));
        fdDoc.append('file', makePdfBlob(`PDF ${tipo}`), `${tipo}.pdf`);
        assert.strictEqual(
          (
            await fetch(`${baseUrl}/api/portal/documents`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${providerToken}` },
              body: fdDoc,
            })
          ).status,
          201
        );
      }

      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/cr-requests`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdBlocked,
          })
        ).status,
        201
      );
    });

    await step('Ronda 7: contraseña fuerte, anti-enumeración, MIME estricto y alertas seguridad', async () => {
      // Contraseña débil -> 400
      const rWeak = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId: '400002105',
          displayName: 'Test Debil',
          email: 'debil@lacuslogistics.com',
          password: '12345678',
        }),
      });
      assert.strictEqual(rWeak.status, 400);

      // Anti-enumeración: proveedor inexistente e inactivo devuelven exactamente el mismo 403
      const rUnk = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId: '999999999',
          displayName: 'Test No Existe',
          email: 'noexiste@prueba.mx',
          password: 'PasswordFuerte2026!',
        }),
      });
      const rInact = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId: '400009999',
          displayName: 'Test Inactivo',
          email: 'inactivo@prueba.mx',
          password: 'PasswordFuerte2026!',
        }),
      });
      assert.strictEqual(rUnk.status, 403);
      assert.strictEqual(rInact.status, 403);
      const unkBody: any = await rUnk.json();
      const inactBody: any = await rInact.json();
      assert.strictEqual(unkBody.error, inactBody.error);

      // MIME application/octet-stream en PDF -> 400
      const fdOctet = new FormData();
      fdOctet.append('ordenCarga', '52414');
      fdOctet.append('remisionPrincipal', 'HT-102');
      fdOctet.append('comentarios', 'Prueba MIME octet-stream');
      fdOctet.append(
        'evidence',
        new Blob(['%PDF-1.4\nHT-102\n%%EOF'], { type: 'application/octet-stream' }),
        'ev_52414.pdf'
      );
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/portal/cr-requests`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${providerToken}` },
            body: fdOctet,
          })
        ).status,
        400
      );

      // API Key inválida -> 401 y alerta registrada
      assert.strictEqual(
        (
          await fetch(`${baseUrl}/api/v1/integration/cr-requests`, {
            headers: { 'X-EMG-API-Key': 'clave-falsa' },
          })
        ).status,
        401
      );

      // POST /api/admin/alerts/test -> 200
      const rTestAlert = await fetch(`${baseUrl}/api/admin/alerts/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(rTestAlert.status, 200);
      const testAlertData: any = await rTestAlert.json();
      assert.strictEqual(testAlertData.alertEmailTo, 'jonatan.hidalgo@grupogondi.com');
      assert.strictEqual(testAlertData.logged, true);

      // GET /api/admin/alerts contiene ambas alertas
      const rAlerts = await fetch(`${baseUrl}/api/admin/alerts?page=1&pageSize=25`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(rAlerts.status, 200);
      const alertsData: any = await rAlerts.json();
      assert.strictEqual(alertsData.alertEmailTo, 'jonatan.hidalgo@grupogondi.com');
      assert.ok(alertsData.items.length >= 2);
    });

    await step('Integración POST /api/v1/integration/ordencargas/sync + Admin listado', async () => {
      const headers = { 'X-EMG-API-Key': env.integrationApiKey, 'Content-Type': 'application/json' };
      const rSync = await fetch(`${baseUrl}/api/v1/integration/ordencargas/sync`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          items: [
            {
              ID: '53001',
              id_proveedor: '400002105',
              estatus: 'Activado',
              contrarecibo: '',
              fecha_carga: '2026-12-30',
              'destino:n_destin': 'VERACRUZ, VER',
            },
          ],
        }),
      });
      assert.strictEqual(rSync.status, 200);
      const syncData: any = await rSync.json();
      assert.strictEqual(syncData.synced, 1);

      const adminOcs: any = await (
        await fetch(`${baseUrl}/api/admin/ordenes-carga?page=1&pageSize=25&q=53001`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).json();
      assert.strictEqual(adminOcs.items.length, 1);
      assert.strictEqual(adminOcs.items[0].ordenCargaId, '53001');
    });

    console.log(`\nTodas las pruebas pasaron: ${passed}/13 OK.`);
  } finally {
    server.close();
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    if (fs.existsSync(tempUploadsDir)) fs.rmSync(tempUploadsDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('[TEST FAIL]', err);
  process.exit(1);
});
