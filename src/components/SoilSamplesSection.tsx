// src/components/SoilSamplesSection.tsx
// Põllu aknas: mullaproovid (asukohaga proov põllu kuju järgi, asukohata põllu numbri järgi), rühmitatud aasta + labor.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Polygon, MultiPolygon } from 'geojson';
import { FlaskConical, ChevronDown, ChevronUp } from 'lucide-react';
import type { SoilLab, SoilSample, SoilSampleMetricKey } from '../types/soilSample';
import { SOIL_METRIC_CONFIG, getSoilMetricColor, getSoilMetricLevel } from '../types/soilSample';
import { SOIL_LAB_LABEL } from '../services/soilSampleFields';
import { sampleBelongsToField } from '../services/soilSampleGeometry';
import { SoilSampleDialog } from './SoilSampleDialog';
import { AttachmentCount } from './attachments/AttachmentCount';
import { Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, SectionTitle, detailSectionClass, notesTextClass, soilValueClass, soilFootnoteClass, soilYearCellClass } from './ui';

interface SoilSamplesSectionProps {
  fieldId: number | string;
  fieldCode?: string;
  fieldLabel: string;
  geometry: Polygon | MultiPolygon | null;
  samples: SoilSample[];
  onSampleUpdated?: (s: SoilSample) => void;
  onStartDraw?: (s: SoilSample, fieldId: number | string, field: Polygon | MultiPolygon) => void;
  initialSampleId?: number | null;
}

type ValueKey = Exclude<SoilSampleMetricKey, 'age'>;

const METRICS: ValueKey[] = ['ph', 'phosphorus', 'potassium', 'calcium', 'magnesium', 'organicCarbon', 'limeRequirement'];

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined ? '–' : String(Math.round(n * 100) / 100).replace('.', ',');

const average = (values: (number | null | undefined)[]): number | null => {
  const nums = values.filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(v));
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
};

const groupKey = (year: number, lab: SoilLab) => `${year}|${lab}`;

export const SoilSamplesSection: React.FC<SoilSamplesSectionProps> = ({
  fieldId, fieldCode, fieldLabel, geometry, samples, onSampleUpdated, onStartDraw, initialSampleId
}) => {
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [openSampleId, setOpenSampleId] = useState<number | null>(initialSampleId ?? null);

  const groups = useMemo(() => {
    const mine = samples.filter((s) => sampleBelongsToField(s, fieldCode, geometry));
    const map = new Map<string, { year: number; lab: SoilLab; list: SoilSample[] }>();
    for (const s of mine) {
      const key = groupKey(s.year, s.lab);
      const g = map.get(key);
      if (g) g.list.push(s);
      else map.set(key, { year: s.year, lab: s.lab, list: [s] });
    }
    return [...map.entries()].sort((a, b) => b[1].year - a[1].year || a[1].lab.localeCompare(b[1].lab));
  }, [samples, fieldCode, geometry]);

  // Viimased proovid refis: efekt käivitub ainult initialSampleId muutusel, mitte iga proovi salvestamisel
  const samplesRef = useRef(samples);
  samplesRef.current = samples;
  useEffect(() => {
    if (initialSampleId == null) return;
    setOpenSampleId(initialSampleId);
    const s = samplesRef.current.find((x) => x.id === initialSampleId);
    if (s) setOpenGroups((prev) => new Set(prev).add(groupKey(s.year, s.lab)));
  }, [initialSampleId]);

  const toggleGroup = (key: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const currentYear = new Date().getFullYear();
  // Otsitakse põllu proovide seast: kui proov põllult kaob (nt asukoht eemaldati), aken sulgub
  const open = openSampleId != null ? groups.flatMap(([, g]) => g.list).find((s) => s.id === openSampleId) : undefined;

  return (
    <div className={detailSectionClass}>
      <SectionTitle>
        <FlaskConical size={14} />
        <span>Mullaproovid</span>
      </SectionTitle>

      {groups.length === 0 ? (
        <p className={notesTextClass}>Sellel põllul pole mullaproove.</p>
      ) : (
        <>
          <Table dense bordered>
            <TableHeader>
              <TableRow>
                <TableHead>Aasta · labor</TableHead>
                <TableHead numeric>Proove</TableHead>
                {METRICS.map((k) => (
                  <TableHead key={k} numeric>{SOIL_METRIC_CONFIG[k].short}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map(([key, { year, lab, list }]) => {
                const age = currentYear - year;
                const isOpen = openGroups.has(key);
                return (
                  <React.Fragment key={key}>
                    <TableRow onClick={() => toggleGroup(key)} aria-expanded={isOpen} title="Näita proovide kaupa">
                      <TableCell>
                        <span className={soilYearCellClass}>
                          {isOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                          {year} · {SOIL_LAB_LABEL[lab]}
                          {age > 0 && (
                            <span className="text-2xs font-normal leading-natural">
                              {age} a<span className="ml-1 inline-block size-2 rounded-full align-middle" style={{ backgroundColor: getSoilMetricColor('age', age) }} />
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell numeric>{list.length}</TableCell>
                      {METRICS.map((k) => {
                        const avg = average(list.map((s) => s[k]));
                        return (
                          <TableCell key={k} numeric className={soilValueClass} data-level={getSoilMetricLevel(k, avg)}>
                            {fmt(avg)}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                    {isOpen &&
                      list.map((s) => (
                        <TableRow key={s.id} tone="muted" onClick={() => setOpenSampleId(s.id)} title="Ava proov">
                          <TableCell>
                            {s.sampleName ?? `Proov ${s.sampleNumber}`}
                            <AttachmentCount count={s.attachmentCount ?? 0} className="ml-1" />
                            {!s.geometry && <> <Badge>asukohata</Badge></>}
                          </TableCell>
                          <TableCell numeric />
                          {METRICS.map((k) => {
                            const v = s[k];
                            return (
                              <TableCell key={k} numeric className={soilValueClass} data-level={getSoilMetricLevel(k, v)}>
                                {fmt(v)}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      ))}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
          <p className={soilFootnoteClass}>Keskmised; P, K, Ca, Mg mg/kg · Corg % · lubjatarve t/ha. Proovi real klõpsates näed kõiki näitajaid.</p>
        </>
      )}

      {open && (
        <SoilSampleDialog
          sample={open}
          fieldLabel={fieldLabel}
          onClose={() => setOpenSampleId(null)}
          onSaved={(s) => onSampleUpdated?.(s)}
          onStartDraw={geometry && onStartDraw ? () => { setOpenSampleId(null); onStartDraw(open, fieldId, geometry); } : undefined}
        />
      )}
    </div>
  );
};
