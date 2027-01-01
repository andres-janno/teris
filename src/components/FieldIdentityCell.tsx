// src/components/FieldIdentityCell.tsx — ühtne põllulahter (Põllud, Külvikord, Põllutööd):
// Kitsas veerg telefonis (FIELD_COLUMN_CLASS): number ja ikoonid esimesel real, nimi nende all täislaiuses.
// PRIA number, nimi, paremal muutmise ja kaardikuju ikoonid; all PRIA massiivi tunnus, operaator ja pindala.
import React from 'react';
import { Crosshair, Pencil, User } from 'lucide-react';
import type { MasterField } from '../types/fieldRegister';
import { Badge, Button, cn } from './ui';
import { tableNameClass, tableTitleLineClass } from './ui/variants';

/** Kinnitatud põllu veeru laius tabelites: 300px, telefonis 148px, et andmetele jääks ruumi. */
export const FIELD_COLUMN_CLASS = 'w-75 min-w-75 max-w-75 max-sm:w-37 max-sm:min-w-37 max-sm:max-w-37';

export interface FieldIdentityCellProps {
  field: MasterField;
  areaHa?: number | null;
  areaTitle?: string;
  /** Tuhmim pindala, nt kui valitud aastal kirje puudub ja näidatakse teise aasta pindala */
  areaMuted?: boolean;
  year: number;
  hasGeometry?: boolean;
  onEdit?: () => void;
  onShowShape?: () => void;
}

const fmtHa = (v: number) => v.toLocaleString('et-EE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const FieldIdentityCell: React.FC<FieldIdentityCellProps> = ({
  field,
  areaHa,
  areaTitle,
  areaMuted = false,
  year,
  hasGeometry = false,
  onEdit,
  onShowShape
}) => {
  const showShape = Boolean(onShowShape && hasGeometry);
  const actionCount = (onEdit ? 1 : 0) + (showShape ? 1 : 0);

  return (
    <>
      {actionCount > 0 && (
        <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5">
          {onEdit && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              title="Muuda põllu andmeid"
            >
              <Pencil size={14} />
            </Button>
          )}
          {showShape && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={(e) => {
                e.stopPropagation();
                onShowShape!();
              }}
              title={`Näita ${year}. a põllu kuju`}
            >
              <Crosshair size={13} />
            </Button>
          )}
        </div>
      )}

      <div className={cn(tableTitleLineClass, actionCount >= 2 ? 'pr-13' : actionCount === 1 ? 'pr-7' : undefined, field.num && 'max-sm:pr-0')}>
        {field.num && (
          <Badge tone="success" variant="outline" size="md" className="num shrink-0" title="PRIA põllu number">
            Nr {field.num}
          </Badge>
        )}
        <span className={cn(tableNameClass, field.num && 'max-sm:basis-full')} title={field.name}>
          {field.name}
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {field.fieldCode && (
            <Badge tone="info" className="num" title="PRIA massiivi number">
              {field.fieldCode}
            </Badge>
          )}
        </div>
        {areaHa != null && (
          <span
            className={cn(
              'ml-auto shrink-0 whitespace-nowrap text-sm font-medium tabular-nums',
              areaMuted ? 'text-subtle' : 'text-foreground'
            )}
            title={areaTitle}
          >
            {fmtHa(areaHa)} ha
          </span>
        )}
      </div>

      {/* Operaator eraldi real */}
      {field.operatorName && (
        <div className="mt-1 flex min-w-0">
          <Badge title="Operaator">
            <User size={11} className="shrink-0 opacity-75" />
            {field.operatorName}
          </Badge>
        </div>
      )}
    </>
  );
};
