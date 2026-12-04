import { createContext, useContext } from 'react';

// Acceso efectivo al módulo de la ruta actual (lo provee RequirePermission).
export const ModuleAccessContext = createContext({ canEdit: true, canDelete: true });

export function useModuleAccess() {
  return useContext(ModuleAccessContext);
}