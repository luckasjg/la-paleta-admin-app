import moment from 'moment';

/** Limpia acentos y caracteres no válidos para nombres de archivo. */
const safe = (text) =>
  String(text || 'Reporte')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');

/** Nombre de reporte con formato Área_fecha (fecha local YYYY-MM-DD). */
export function reportFileName(area, ext) {
  const base = `${safe(area)}_${moment().format('YYYY-MM-DD')}`;
  return ext ? `${base}.${ext}` : base;
}

/**
 * Abre el diálogo de impresión proponiendo el nombre Área_fecha
 * (el navegador usa el título del documento como nombre del PDF).
 */
export function printWithName(area) {
  const previous = document.title;
  document.title = reportFileName(area);
  const restore = () => {
    document.title = previous;
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);
  window.print();
}