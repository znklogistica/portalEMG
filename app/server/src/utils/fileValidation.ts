import path from 'path';

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_XML_BYTES = 2 * 1024 * 1024; // 2 MB

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');

/**
 * Valida estrictamente que el archivo subido sea un PDF real (extensión, MIME, magic bytes %PDF- y <= 10 MB).
 */
export function validatePdfUpload(file: Express.Multer.File, label = 'archivo'): string | null {
  if (!file || !file.buffer) {
    return `El ${label} es obligatorio.`;
  }
  if (file.size > MAX_PDF_BYTES || file.buffer.length > MAX_PDF_BYTES) {
    return `El archivo excede el límite máximo de 10 MB.`;
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext !== '.pdf') {
    return `Solo se permiten archivos PDF (.pdf) para ${label}. Archivo recibido: '${file.originalname}'.`;
  }
  const mime = String(file.mimetype || '').toLowerCase();
  if (mime !== 'application/pdf') {
    return `Tipo MIME inválido para ${label} (${mime || 'vacío'}). Debe ser estrictamente application/pdf.`;
  }
  if (file.buffer.length < 5 || !file.buffer.subarray(0, 5).equals(PDF_MAGIC)) {
    return `El contenido de ${label} no corresponde a un PDF válido (encabezado %PDF- ausente).`;
  }
  return null;
}

/**
 * Valida que el archivo XML CFDI tenga extensión .xml y pese máximo 2 MB.
 */
export function validateXmlUpload(file: Express.Multer.File): string | null {
  if (!file || !file.buffer) {
    return 'El archivo XML CFDI es obligatorio.';
  }
  if (file.size > MAX_XML_BYTES || file.buffer.length > MAX_XML_BYTES) {
    return 'El archivo XML excede el límite máximo de 2 MB.';
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext !== '.xml') {
    return `Solo se permiten archivos XML (.xml) en el campo xml. Archivo recibido: '${file.originalname}'.`;
  }
  const mime = String(file.mimetype || '').toLowerCase();
  if (
    mime &&
    !['text/xml', 'application/xml', 'application/octet-stream', 'text/plain'].includes(mime)
  ) {
    return `Tipo MIME inválido para XML (${mime}).`;
  }
  return null;
}
