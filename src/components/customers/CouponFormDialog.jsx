import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  getDefaultCouponExpiryDateInput,
  toCaracasDateInput,
  toCaracasEndOfDayIso,
} from '@/lib/couponExpiration';

const buildEmpty = () => ({
  title: 'Cupón de bienvenida',
  benefit: '',
  description: '',
  expires_at: getDefaultCouponExpiryDateInput(),
});

export default function CouponFormDialog({ open, onOpenChange, coupon, onSave }) {
  const [form, setForm] = useState(buildEmpty);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (coupon) {
      setForm({
        title: coupon.title || '',
        benefit: coupon.benefit || '',
        description: coupon.description || '',
        expires_at: toCaracasDateInput(coupon.expires_at),
      });
    } else {
      setForm(buildEmpty());
    }
  }, [open, coupon]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const valid = form.title.trim() && form.benefit.trim();

  const submit = async () => {
    setSaving(true);
    await onSave({
      title: form.title.trim(),
      benefit: form.benefit.trim(),
      description: form.description.trim(),
      expires_at: toCaracasEndOfDayIso(form.expires_at),
    });
    setSaving(false);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{coupon ? 'Editar cupón' : 'Asignar cupón'}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Nombre</Label><Input value={form.title} onChange={set('title')} /></div>
          <div><Label>Beneficio *</Label><Input value={form.benefit} onChange={set('benefit')} placeholder="Ej. 1 helado pequeño gratis, 10% de descuento…" /></div>
          <div><Label>Condiciones / cómo usarlo</Label><Textarea value={form.description} onChange={set('description')} placeholder="Ej. Válido en tienda, una sola vez" /></div>
          <div className="space-y-1">
            <Label>Vence (editable; 1 mes por defecto)</Label>
            <Input type="date" value={form.expires_at} onChange={set('expires_at')} />
            <p className="text-[11px] text-muted-foreground">
              Vigencia hasta las 11:59 p. m. (hora Venezuela) del día elegido. Déjalo vacío si no vence.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button disabled={!valid || saving} onClick={submit}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
