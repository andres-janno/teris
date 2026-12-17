// src/components/WeighingFieldsInput.tsx — koorma põllud: üks põld või mitu põldu punkrite järgi (tühi = põld teadmata)
import React from 'react';
import { Plus } from 'lucide-react';
import { Button, NumberInput, Select } from './ui';

export interface WeighingFieldValue { fieldSeasonId: number; bunkers: number | null }

interface Props {
  value: WeighingFieldValue[];
  onChange: (value: WeighingFieldValue[]) => void;
  options: { fieldSeasonId: number; label: string }[];
  id?: string;
  disabled?: boolean;
  size?: 'sm' | 'md'; // sm = tabelis, md = vormis
}

/** Vigade tekst enne saatmist; null = korras. */
export const weighingFieldsError = (value: WeighingFieldValue[]): string | null =>
  value.length > 1 && value.some((f) => !(f.bunkers && f.bunkers > 0)) ? 'Mitme põllu koormal sisesta iga põllu punkrite arv' : null;

export const WeighingFieldsInput: React.FC<Props> = ({ value, onChange, options, id, disabled, size = 'sm' }) => {
  const free = options.filter((o) => !value.some((f) => f.fieldSeasonId === o.fieldSeasonId));
  const rows: (WeighingFieldValue | null)[] = value.length ? value : [null];
  const pick = (i: number, v: string) => {
    if (!v) onChange(value.filter((_, j) => j !== i));
    else if (!value.length) onChange([{ fieldSeasonId: Number(v), bunkers: null }]);
    else onChange(value.map((f, j) => (j === i ? { ...f, fieldSeasonId: Number(v) } : f)));
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {rows.map((f, i) => (
        <div key={f?.fieldSeasonId ?? 'empty'} className="flex min-w-0 items-center gap-1">
          <Select size={size} id={i === 0 ? id : undefined} aria-label="Põld" className="min-w-0 flex-1" disabled={disabled} value={f ? String(f.fieldSeasonId) : ''} onValueChange={(v) => pick(i, v)}
            options={[
              { value: '', label: value.length > 1 ? '– eemalda –' : '– põld teadmata –' },
              ...options.filter((o) => o.fieldSeasonId === f?.fieldSeasonId || free.includes(o)).map((o) => ({ value: String(o.fieldSeasonId), label: o.label }))
            ]} />
          {f && value.length > 1 && (
            <NumberInput size={size} className="w-20 shrink-0" aria-label="Punkreid" placeholder="punkrit" disabled={disabled} decimals={2} value={f.bunkers}
              onChange={(n) => onChange(value.map((x, j) => (j === i ? { ...x, bunkers: n } : x)))} />
          )}
          {i === rows.length - 1 && value.length > 0 && free.length > 0 && (
            <Button type="button" variant="ghost" size="icon-sm" title="Lisa põld (koorem mitmelt põllult)" aria-label="Lisa põld" disabled={disabled}
              onClick={() => onChange([...value, { fieldSeasonId: free[0].fieldSeasonId, bunkers: null }])}><Plus size={14} /></Button>
          )}
        </div>
      ))}
    </div>
  );
};
