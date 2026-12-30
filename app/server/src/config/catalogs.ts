export interface PositionCatalogItem {
  id: number;
  code: string;
  name: string;
  defaultAuth: 'Autorizado' | 'Consultar';
  isSpecialTariff: boolean;
  isSurchargeEligible: boolean;
}

/**
 * Espejo exacto de la tabla `c_posiciones` de Access / SharePoint EMG Tráfico.
 */
export const C_POSICIONES: PositionCatalogItem[] = [
  { id: 1, code: 'ZFL1', name: 'Flete', defaultAuth: 'Autorizado', isSpecialTariff: false, isSurchargeEligible: false },
  { id: 2, code: 'ZFL2', name: 'Flete (Manual)', defaultAuth: 'Consultar', isSpecialTariff: false, isSurchargeEligible: true },
  { id: 3, code: 'ZDE1', name: 'Demoras', defaultAuth: 'Consultar', isSpecialTariff: false, isSurchargeEligible: true },
  { id: 4, code: 'ZEX1', name: 'Exedente de tarifa', defaultAuth: 'Consultar', isSpecialTariff: false, isSurchargeEligible: true },
  { id: 5, code: 'ZMA1', name: 'Maniobras', defaultAuth: 'Autorizado', isSpecialTariff: false, isSurchargeEligible: true },
  { id: 6, code: 'ZOT1', name: 'Otros', defaultAuth: 'Consultar', isSpecialTariff: false, isSurchargeEligible: true },
  { id: 7, code: 'ZRE1', name: 'Reparto', defaultAuth: 'Consultar', isSpecialTariff: false, isSurchargeEligible: true },
  { id: 8, code: 'ZRT1', name: 'Retorno-Devolucion', defaultAuth: 'Consultar', isSpecialTariff: false, isSurchargeEligible: true },
  { id: 9, code: 'ZFL3', name: 'Flete T. Especial', defaultAuth: 'Consultar', isSpecialTariff: true, isSurchargeEligible: false },
  { id: 10, code: 'ZDE2', name: 'DemorasT.Especial', defaultAuth: 'Consultar', isSpecialTariff: true, isSurchargeEligible: true },
  { id: 12, code: 'ZMA2', name: 'Maniobras T.Especial', defaultAuth: 'Consultar', isSpecialTariff: true, isSurchargeEligible: true },
  { id: 13, code: 'ZOT2', name: 'OtrosT.Especial', defaultAuth: 'Consultar', isSpecialTariff: true, isSurchargeEligible: true },
  { id: 15, code: 'ZRT2', name: 'Ret-Dev.T.Especial', defaultAuth: 'Consultar', isSpecialTariff: true, isSurchargeEligible: true },
];

export const DOCUMENT_TYPES = [
  { code: 'SUA_LISTADO', label: 'SUA - Listado de Personal', requiresExpiration: true, description: 'Cédula mensual de trabajadores ante IMSS' },
  { code: 'SUA_PAGO', label: 'SUA - Comprobante de Pago', requiresExpiration: true, description: 'Comprobante bancario de pago mensual SUA/IMSS' },
  { code: 'CSF', label: 'Constancia de Situación Fiscal (CSF)', requiresExpiration: true, description: 'Emitida por el SAT (vigencia recomendada 30-90 días)' },
  { code: 'OPINION_32D', label: 'Opinión de Cumplimiento 32-D', requiresExpiration: true, description: 'Opinión positiva SAT vigente' },
  { code: 'POLIZA_SEGURO', label: 'Póliza de Seguro de Carga / RC', requiresExpiration: true, description: 'Póliza vigente de unidades y carga' },
  { code: 'ACTA_CONTRATO', label: 'Acta Constitutiva / Contrato', requiresExpiration: false, description: 'Documentación legal y contrato de prestación de servicios' },
  { code: 'OTRO', label: 'Otro Documento', requiresExpiration: false, description: 'Anexos adicionales solicitados por Tráfico o CXP' },
] as const;

export type DocumentTypeCode = (typeof DOCUMENT_TYPES)[number]['code'];

export const PROVIDER_ALLOWED_POSITION_IDS: readonly number[] = [1, 3, 5, 6];
export const PROVIDER_SURCHARGE_POSITION_IDS: readonly number[] = [3, 5, 6];

export const PROVIDER_POSITIONS: PositionCatalogItem[] = C_POSICIONES.filter((p) =>
  PROVIDER_ALLOWED_POSITION_IDS.includes(p.id)
);

export const PROVIDER_SURCHARGE_POSITIONS: PositionCatalogItem[] = C_POSICIONES.filter((p) =>
  PROVIDER_SURCHARGE_POSITION_IDS.includes(p.id)
);

export function getPositionById(id: number): PositionCatalogItem | undefined {
  return C_POSICIONES.find((p) => p.id === Number(id));
}

export function isProviderAllowedPosition(id: number): boolean {
  return PROVIDER_ALLOWED_POSITION_IDS.includes(Number(id));
}

export function isProviderSurchargePosition(id: number): boolean {
  return PROVIDER_SURCHARGE_POSITION_IDS.includes(Number(id));
}

export function isValidDocumentType(code: string): code is DocumentTypeCode {
  return DOCUMENT_TYPES.some((d) => d.code === code);
}
