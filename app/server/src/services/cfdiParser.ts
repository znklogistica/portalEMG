import { XMLParser } from 'fast-xml-parser';
import type { CfdiParsedData } from '../types/models';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: false,
});

function toNumber(value: unknown, fallback = 0): number {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(num) ? num : fallback;
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

/**
 * Parsea un XML CFDI 4.0 (o 3.3 compatible) con fast-xml-parser y extrae
 * los campos clave para precaptura en `c_facturas`.
 */
export function parseCfdiXml(xmlContent: string): CfdiParsedData {
  if (!xmlContent || !xmlContent.trim()) {
    throw new Error('El archivo XML está vacío.');
  }

  const parsed = parser.parse(xmlContent);
  const comprobante = parsed?.Comprobante;
  if (!comprobante) {
    throw new Error('El archivo no contiene un nodo raíz Comprobante CFDI válido.');
  }

  const emisor = comprobante.Emisor || {};
  const receptor = comprobante.Receptor || {};
  const complemento = comprobante.Complemento || {};
  const timbre = complemento.TimbreFiscalDigital || {};

  const uuid = String(timbre['@_UUID'] || timbre['@_uuid'] || '').trim().toUpperCase();
  if (!uuid) {
    throw new Error('El XML no contiene TimbreFiscalDigital con UUID.');
  }

  // Impuestos globales (traslados IVA 002 y retenciones IVA 002)
  let iva = 0;
  let retencionIva = 0;
  const impuestos = comprobante.Impuestos;
  if (impuestos) {
    const traslados = asArray(impuestos.Traslados?.Traslado);
    for (const t of traslados) {
      const imp = String(t?.['@_Impuesto'] || '').trim();
      if (imp === '002' || imp.toUpperCase() === 'IVA') {
        iva += toNumber(t?.['@_Importe']);
      }
    }
    const retenciones = asArray(impuestos.Retenciones?.Retencion);
    for (const r of retenciones) {
      const imp = String(r?.['@_Impuesto'] || '').trim();
      if (imp === '002' || imp.toUpperCase() === 'IVA') {
        retencionIva += toNumber(r?.['@_Importe']);
      }
    }
    if (iva === 0 && impuestos['@_TotalImpuestosTrasladados'] !== undefined) {
      iva = toNumber(impuestos['@_TotalImpuestosTrasladados']);
    }
    if (retencionIva === 0 && impuestos['@_TotalImpuestosRetenidos'] !== undefined) {
      retencionIva = toNumber(impuestos['@_TotalImpuestosRetenidos']);
    }
  }

  const rawConceptos = asArray(comprobante.Conceptos?.Concepto);
  const conceptos = rawConceptos.map((c: any) => ({
    claveProdServ: c?.['@_ClaveProdServ'] ? String(c['@_ClaveProdServ']) : undefined,
    descripcion: String(c?.['@_Descripcion'] || '').trim(),
    cantidad: toNumber(c?.['@_Cantidad'], 1),
    valorUnitario: toNumber(c?.['@_ValorUnitario'], 0),
    importe: toNumber(c?.['@_Importe'], 0),
  }));

  return {
    uuid,
    serie: String(comprobante['@_Serie'] || '').trim(),
    folio: String(comprobante['@_Folio'] || '').trim(),
    fecha: String(comprobante['@_Fecha'] || '').trim(),
    rfcEmisor: String(emisor['@_Rfc'] || '').trim().toUpperCase(),
    nombreEmisor: String(emisor['@_Nombre'] || '').trim(),
    rfcReceptor: String(receptor['@_Rfc'] || '').trim().toUpperCase(),
    nombreReceptor: receptor['@_Nombre'] ? String(receptor['@_Nombre']).trim() : undefined,
    subtotal: Number(toNumber(comprobante['@_SubTotal']).toFixed(2)),
    iva: Number(iva.toFixed(2)),
    retencionIva: Number(retencionIva.toFixed(2)),
    total: Number(toNumber(comprobante['@_Total']).toFixed(2)),
    moneda: String(comprobante['@_Moneda'] || 'MXN').trim().toUpperCase(),
    metodoPago: String(comprobante['@_MetodoPago'] || 'PPD').trim().toUpperCase(),
    usoCfdi: String(receptor['@_UsoCFDI'] || 'G03').trim().toUpperCase(),
    conceptos,
  };
}

/**
 * Verifica si el XML del CFDI contiene el número de contrarrecibo asignado
 * (en conceptos, serie/folio, addenda, comentarios o texto completo).
 */
export function cfdiContainsContrarecibo(rawXml: string, contrarecibo: string): boolean {
  const cr = String(contrarecibo || '').trim();
  if (!cr || !rawXml) return false;
  const normalizedXml = rawXml.replace(/\s+/g, '').toUpperCase();
  const normalizedCr = cr.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const crUpper = cr.toUpperCase();
  if (rawXml.toUpperCase().includes(crUpper)) return true;
  if (normalizedCr && normalizedXml.replace(/[^a-zA-Z0-9]/g, '').includes(normalizedCr)) {
    return true;
  }
  return false;
}
