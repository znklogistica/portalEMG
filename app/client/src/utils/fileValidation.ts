export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_XML_BYTES = 2 * 1024 * 1024; // 2 MB

export function validatePdfFile(file: File | null | undefined): string | null {
  if (!file) return 'Selecciona un archivo PDF.';
  const lowerName = file.name.toLowerCase();
  const hasPdfExt = lowerName.endsWith('.pdf');
  const validMime = !file.type || file.type === 'application/pdf';
  if (!hasPdfExt || !validMime) {
    return 'Solo se permiten archivos PDF (.pdf).';
  }
  if (file.size <= 0) {
    return 'El archivo PDF está vacío.';
  }
  if (file.size > MAX_PDF_BYTES) {
    return 'El archivo excede el límite máximo de 10 MB.';
  }
  return null;
}

export function validateXmlFile(file: File | null | undefined): string | null {
  if (!file) return 'Selecciona un archivo XML CFDI 4.0.';
  const lowerName = file.name.toLowerCase();
  const hasXmlExt = lowerName.endsWith('.xml');
  const validMime =
    !file.type ||
    file.type === 'text/xml' ||
    file.type === 'application/xml' ||
    file.type === 'application/xhtml+xml';
  if (!hasXmlExt || !validMime) {
    return 'Solo se permiten archivos XML (.xml) para el CFDI.';
  }
  if (file.size <= 0) {
    return 'El archivo XML está vacío.';
  }
  if (file.size > MAX_XML_BYTES) {
    return 'El archivo XML excede el límite máximo de 2 MB.';
  }
  return null;
}
