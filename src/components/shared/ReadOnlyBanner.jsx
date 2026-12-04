import React from 'react';
import { Eye } from 'lucide-react';

export default function ReadOnlyBanner({ label }) {
  return (
    <div className="mb-4 flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
      <Eye className="h-4 w-4 flex-none" />
      <span><strong>Solo lectura.</strong> Puedes consultar {label}, pero no crear, modificar ni eliminar registros.</span>
    </div>
  );
}