// Guardia de escritura del módulo activo.
// RequirePermission la fija para usuarios con rol "user" según su matriz;
// el cliente de base44 la consulta antes de crear, modificar o eliminar registros.
let current = null;

export function setWriteGuard(guard) {
  current = guard;
}

export function clearWriteGuard(guard) {
  if (current === guard) current = null;
}

// action: "edit" | "delete". Devuelve un Error si la operación no está permitida.
export function checkWrite(action) {
  if (!current) return null;
  const allowed = action === "delete" ? current.canDelete : current.canEdit;
  if (allowed) return null;
  const verb = action === "delete" ? "eliminar" : "crear o modificar";
  return new Error(`Solo lectura: no tienes permiso para ${verb} en ${current.label}.`);
}