// src/components/morning/WeatherSection.tsx — kokkuvõtte ilmaplokk: päevade kokkuvõte, pritsimisaknad, tolmeldajate öised aknad, tunnitabel.
import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { WeatherBlock, WeatherDay } from '../../types/morning';
import { Alert, Badge, FilterClear, FilterSelect, SectionTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui';
import { dayLabel, fmtRange, fmtWindows, weatherAsOfLabel } from './morningFormat';

export const WEATHER_SOURCE_TEXT = 'Ilmaandmed: Met Norway (CC BY 4.0)';
const MAX_FIELD_NAMES = 8;

function DaySummaryTable({ days, today }: { days: WeatherDay[]; today: string }) {
  return (
    <Table dense>
      <TableHeader>
        <TableRow>
          <TableHead>Päev</TableHead>
          <TableHead>Pritsimisaken</TableHead>
          <TableHead numeric>Temperatuur, °C</TableHead>
          <TableHead numeric>Sademed, mm</TableHead>
          <TableHead numeric>Tuul, m/s</TableHead>
          <TableHead numeric>Puhangud, m/s</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {days.map((d) => (
          <TableRow key={d.date}>
            <TableCell>{dayLabel(d.date, today)}</TableCell>
            <TableCell wrap>
              {d.windows.length ? (
                <span className="flex flex-wrap gap-1">
                  {d.windows.map((w) => <Badge key={`${w.from}-${w.to}`} tone="success">{w.from}–{w.to}</Badge>)}
                </span>
              ) : (
                <span className="text-muted-foreground">aken puudub{d.noWindowReason ? ` (${d.noWindowReason})` : ''}</span>
              )}
            </TableCell>
            <TableCell numeric className="num">{fmtRange(d.temp)}</TableCell>
            <TableCell numeric className="num">{fmtRange(d.precipMm, 1)}</TableCell>
            <TableCell numeric className="num">{fmtRange(d.windMax)}</TableCell>
            <TableCell numeric className="num">{d.gustMax ? fmtRange(d.gustMax) : '–'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function HourTable({ day, today }: { day: WeatherDay; today: string }) {
  return (
    <div className="min-w-0">
      <SectionTitle>{dayLabel(day.date, today)} tunni kaupa</SectionTitle>
      <Table dense scroll="sm">
        <TableHeader>
          <TableRow>
            <TableHead>Aeg</TableHead>
            <TableHead>Pritsimiseks</TableHead>
            <TableHead numeric>°C</TableHead>
            <TableHead numeric>mm</TableHead>
            <TableHead numeric>Tuul, m/s</TableHead>
            <TableHead numeric>Puhang, m/s</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {day.hours.map((h) => (
            <TableRow key={h.time} tone={h.ok ? 'success' : undefined}>
              <TableCell>{h.time}</TableCell>
              <TableCell>
                {h.ok ? <Badge tone="success"><Check size={12} aria-hidden="true" />sobib</Badge> : <span className="text-subtle">–</span>}
              </TableCell>
              <TableCell numeric className="num">{fmtRange(h.tempC)}</TableCell>
              <TableCell numeric className="num">{fmtRange(h.precipMm, 1)}</TableCell>
              <TableCell numeric className="num">{fmtRange(h.windMs)}</TableCell>
              <TableCell numeric className="num">{h.gustMs ? fmtRange(h.gustMs) : '–'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export const WeatherSection: React.FC<{ block: WeatherBlock; today: string; onSelect?: (key: string) => void }> = ({ block, today, onSelect }) => {
  const [picked, setPicked] = useState<string | null>(null);
  const selections = block.available ? block.selections : [];
  const first = selections[0]?.key ?? '';
  const current = selections.find((s) => s.key === picked) ?? selections[0];
  const options = useMemo(() => selections.map((s) => ({ value: s.key, label: s.label })), [selections]);

  if (!block.available) return <Alert tone="warning">{block.message}</Alert>;
  if (!current) return <p className="text-sm text-muted-foreground">Prognoosi ruute pole</p>;

  const choose = (key: string) => { setPicked(key); onSelect?.(key); };
  const names = current.fieldNames;
  const shownNames = names.slice(0, MAX_FIELD_NAMES).join(', ') + (names.length > MAX_FIELD_NAMES ? ` ja veel ${names.length - MAX_FIELD_NAMES}` : '');
  const nightDays = current.days.filter((d) => d.nightWindows !== null);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {block.stale && <Alert tone="warning">Prognoos on vananenud. {weatherAsOfLabel(block.asOf, true)}</Alert>}
      {block.failedFields > 0 && <Alert tone="warning">{block.failedFields} põllu prognoos ei ole saadaval</Alert>}
      {block.skippedFields > 0 && <Alert tone="neutral">{block.skippedFields} põllul puudub kuju, ilmaprognoosi neile ei tehta</Alert>}

      {selections.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <FilterClear active={current.key !== first} onClear={() => choose(first)}>
            <FilterSelect ariaLabel="Ilmaprognoosi ruut" value={current.key} onChange={choose} options={options} defaultValue={first} />
          </FilterClear>
        </div>
      )}
      {names.length > 0 && <p className="text-xs leading-natural text-muted-foreground">Põllud: {shownNames}</p>}

      <DaySummaryTable days={current.days} today={today} />

      {nightDays.length > 0 && (
        <div>
          <SectionTitle>Tolmeldajatele ohtlikud tooted: öised aknad (22:00–05:00)</SectionTitle>
          <ul className="m-0 list-none space-y-0.5 p-0 text-sm">
            {nightDays.map((d) => (
              <li key={d.date}><span className="text-muted-foreground">{dayLabel(d.date, today)}:</span> {fmtWindows(d.nightWindows ?? [])}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 max-[1101px]:grid-cols-1">
        {current.days.map((d) => <HourTable key={d.date} day={d} today={today} />)}
      </div>

      <p className="text-xs leading-natural text-muted-foreground">
        {block.stale ? '' : `${weatherAsOfLabel(block.asOf, false)}. `}{WEATHER_SOURCE_TEXT}
      </p>
    </div>
  );
};
