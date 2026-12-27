import React from 'react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export default function ResumeConfirmDialog({ pending, cartCount, onCancel, onConfirm }) {
  return (
    <AlertDialog open={!!pending} onOpenChange={onCancel}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Reemplazar la orden actual?</AlertDialogTitle>
          <AlertDialogDescription>
            El carrito actual tiene {cartCount} ítem(s) sin cobrar. Si reanudas el
            turno #{pending?.turn}, la orden en curso se descartará. Puedes
            dejarla en espera primero.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={() => onConfirm(pending)}>Reanudar de todos modos</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}