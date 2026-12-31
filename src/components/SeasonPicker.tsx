// src/components/SeasonPicker.tsx — ühine hooaasta valik (nupurida, suletud hooajal lukuikoon).
import React from 'react';
import { Calendar, Lock } from 'lucide-react';
import type { FarmingSeason } from '../types/season';
import { ToggleGroup, ToggleGroupItem } from './ui';
import { yearLabelClass } from './ui/variants';

interface SeasonPickerProps {
  years: number[];
  value: number;
  onChange: (year: number) => void;
  seasons?: FarmingSeason[]; // puudumisel lukku ja olekut ei näidata
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
}

export const SeasonPicker: React.FC<SeasonPickerProps> = ({ years, value, onChange, seasons, hideLabel = false, disabled, className }) => (
  <>
    {!hideLabel && (
      <span className={yearLabelClass}>
        <Calendar size={15} />
        <span>Hooaeg:</span>
      </span>
    )}
    <ToggleGroup className={className} variant="pills" aria-label="Hooaasta" disabled={disabled} value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      {years.map((year) => {
        const isLocked = seasons?.find((s) => s.year === year)?.isLocked ?? false;
        return (
          <ToggleGroupItem
            key={year}
            value={String(year)}
            title={seasons && `${year}. a hooaeg ${isLocked ? '(Suletud muudatusteks)' : '(Aktiivne)'}`}
          >
            {year}
            {isLocked && <Lock size={10} />}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  </>
);
