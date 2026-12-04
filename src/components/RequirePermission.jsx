import React, { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePermission } from '@/lib/usePermission';
import { PERMISSION_MODULES } from '@/lib/permissions';
import { ModuleAccessContext } from '@/lib/moduleAccess';
import { setWriteGuard, clearWriteGuard } from '@/lib/writeGuard';
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner';

/**
 * Protege una ruta exigiendo un permiso (view por defecto) y aplica
 * los niveles editar/eliminar de la matriz a los usuarios con rol "user".
 * Admin y gerente conservan acceso de escritura completo en los módulos que ven.
 */
export default function RequirePermission({ module, action = 'view', fallbackPath = '/pos', children }) {
  const { can, user } = usePermission();
  const navigate = useNavigate();
  const allowed = can(module, action);
  const restricted = (user?.role || 'user') === 'user';
  const canEdit = !restricted || can(module, 'edit');
  const canDelete = !restricted || can(module, 'delete');
  const label = PERMISSION_MODULES.find((m) => m.key === module)?.label || module;

  const guard = useMemo(
    () => (restricted ? { canEdit, canDelete, label } : null),
    [restricted, canEdit, canDelete, label]
  );
  // Se fija durante el render para cubrir también las escrituras de los efectos de montaje.
  setWriteGuard(guard);
  useEffect(() => () => clearWriteGuard(guard), [guard]);

  useEffect(() => {
    if (user && !allowed) navigate(fallbackPath, { replace: true });
  }, [user, allowed, navigate, fallbackPath]);

  const access = useMemo(() => ({ canEdit, canDelete }), [canEdit, canDelete]);

  if (!allowed) return null;
  return (
    <ModuleAccessContext.Provider value={access}>
      {!canEdit && <ReadOnlyBanner label={label} />}
      {children}
    </ModuleAccessContext.Provider>
  );
}