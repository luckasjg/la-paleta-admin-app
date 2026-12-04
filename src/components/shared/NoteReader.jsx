import React, { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

const DocIcon = () => (
  <svg className="w-[19px] h-[21px] flex-none text-[#2563EB]" viewBox="0 0 20 22" fill="none" aria-hidden="true">
    <path d="M4 1.5h7l5 5v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="M11 1.8v5h4.8M6.5 11h7M6.5 14h7M6.5 17h4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export default function NoteReader({ note, title = 'Notas', className = 'max-w-32' }) {
  const [open, setOpen] = useState(false);
  if (!note) return <span className="text-sm text-muted-foreground">—</span>;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Ver nota completa"
        className={`block w-full text-left truncate text-sm text-[#64748B] leading-[1.45] rounded-md px-1.5 py-0.5 -mx-1.5 cursor-pointer border border-transparent transition-[box-shadow,border-color] duration-[180ms] hover:border-[#93C5FD] hover:shadow-[0_6px_16px_#17255415] active:shadow-[inset_0_2px_5px_#17255412] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-[#2563EB] focus-visible:outline-offset-[3px] ${className}`}
      >
        {note}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md bg-[#EFF6FF] border-[#BFDBFE] text-[#172554] rounded-2xl shadow-[0_12px_30px_#17255418]">
          <div className="flex items-center gap-[9px]">
            <DocIcon />
            <DialogTitle className="m-0 font-[Georgia,'Times_New_Roman',serif] text-[17px] font-semibold leading-[1.15] tracking-[-0.02em]">
              {title}
            </DialogTitle>
          </div>
          <DialogDescription asChild>
            <div className="px-[14px] py-[13px] bg-white border border-[#DBEAFE] rounded-[10px] max-h-[60vh] overflow-y-auto animate-[note-open_.48s_cubic-bezier(.2,.8,.2,1)_both]">
              <p className="m-0 text-[13px] leading-[1.5] text-[#172554] whitespace-pre-wrap [overflow-wrap:anywhere]">{note}</p>
            </div>
          </DialogDescription>
        </DialogContent>
      </Dialog>
    </>
  );
}