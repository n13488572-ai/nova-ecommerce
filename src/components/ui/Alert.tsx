import React from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

type AlertTone = 'error' | 'success' | 'info' | 'warning';

interface AlertProps {
  tone?: AlertTone;
  title?: string;
  children: React.ReactNode;
  className?: string;
}

const TONE_STYLES: Record<AlertTone, string> = {
  error: 'border-rose-200 bg-rose-50/70 text-[#141311]',
  success: 'border-emerald-200 bg-emerald-50/60 text-[#141311]',
  warning: 'border-amber-200 bg-amber-50/70 text-[#141311]',
  info: 'border-[#E5E0D8] bg-[#F2EFEA] text-[#141311]',
};

export function Alert({
  tone = 'info',
  title,
  children,
  className = '',
}: AlertProps) {
  const Icon =
    tone === 'success' ? CheckCircle2 : tone === 'error' || tone === 'warning' ? AlertCircle : Info;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`border rounded-2xl p-4 text-xs leading-relaxed flex items-start gap-3 ${TONE_STYLES[tone]} ${className}`}
    >
      <Icon className="w-4 h-4 shrink-0 mt-0.5 text-[#141311]" />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-semibold text-[#141311]">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
