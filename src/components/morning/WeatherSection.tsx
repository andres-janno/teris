// src/components/morning/WeatherSection.tsx — kokkuvõtte ilmaplokk: päevade kokkuvõte, pritsimisaknad, tolmeldajate öised aknad, tunnitabel.
import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { pollinatorNightNote } from '../../services/sprayWindows';
import type { WeatherBlock, WeatherDay } from '../../types/morning';
import { Alert, Badge, FilterClear, FilterSelect, SectionTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui';
import { dayLabel, fmtRange, fmtWindows, weatherAsOfLabel } from './morningFormat';

export const WEATHER_SOURCE_TEXT = 'Ilmaandmed: Met Norway (CC BY 4.0)';
const MAX_FIELD_NAMES = 8;

/** Tunnirea võti: kellakeeramise päeval on sama kellaaeg (03:00) kaks korda, seega indeks on võtmes. */
export const hourRowKey = (time: string, index: number): string => `${time}-${index}`;

/** Pritsimisaken päeva kohta: sildid või põhjus, miks akent pole. */
function DayWindows({ d }: { d: WeatherDay }) {
  return d.windows.length ? (
    <span className="flex flex-wrap gap-1">
      {d.windows.map((w) => <Badge key={`${w.from}-${w.to}`} tone="success">{w.from}–{w.to}</Badge>)}
    </span>
  ) : (
    <span className="text-muted-foreground">aken puudub{d.noWindowReason ? ` (${d.noWindowReason})` : ''}</span>
  );
}

/** Telefonis (kuni 561 px) on päevatabeli asemel päev-päevalt kaart: kõik väärtused nähtavad ilma külgkeritamiseta. */
function DaySummaryCards({ days, today }: { days: WeatherDay[]; today: string }) {
  return (
    <div className="hidden flex-col gap-2 max-[561px]:flex" data-testid="day-cards">
      {days.map((d) => (
        <div key={d.date} className="rounded-md border border-border p-2.5 text-sm">
          <div className="mb-1 font-medium">{dayLabel(d.date, today)}</div>
          <div className="mb-1.5"><DayWindows d={d} /></div>
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-xs">
            <dt className="text-muted-foreground">Temperatuur, °C</dt><dd className="num m-0 text-right">{fmtRange(d.temp, 1)}</dd>
            <dt className="text-muted-foreground">Sademed, mm</dt><dd className="num m-0 text-right">{fmtRange(d.precipMm, 1)}</dd>
            <dt className="text-muted-foreground">Tuul, m/s</dt><dd className="num m-0 text-right">{fmtRange(d.windMax, 1)}</dd>
            <dt className="text-muted-foreground">Puhangud, m/s</dt><dd className="num m-0 text-right">{d.gustMax ? fmtRange(d.gustMax, 1) : '–'}</dd>
          </dl>
        </div>
      ))}
    </div>
  );
}

function DaySummaryTable({ days, today }: { days: WeatherDay[]; today: string }) {
  return (
    <>
      <DaySummaryCards days={days} today={today} />
      <DaySummaryTableWide days={days} today={today} />
    </>
  );
}

function DaySummaryTableWide({ days, today }: { days: WeatherDay[]; today: string }) {
  return (
    <Table dense containerClassName="max-[561px]:hidden">
      <TableHeader>
        <TableRow>
          <TableHead>Päev</TableHead>
          <TableHead>Pritsimisaken</TableHead>
          <TableHead numeric>Temperatuur, °C</TableHead>
          <TableHead numeric>Sademed, mm</TableHead>
          <TableHead numeric className="max-[561px]:whitespace-normal">Tuul, m/s</TableHead>
          <TableHead numeric>Puhangud, m/s</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {days.map((d) => (
          <TableRow key={d.date}>
            <TableCell>{dayLabel(d.date, today)}</TableCell>
            <TableCell wrap><DayWindows d={d} /></TableCell>
            <TableCell numeric className="num">{fmtRange(d.temp, 1)}</TableCell>
            <TableCell numeric className="num">{fmtRange(d.precipMm, 1)}</TableCell>
            <TableCell numeric className="num">{fmtRange(d.windMax, 1)}</TableCell>
            <TableCell numeric className="num">{d.gustMax ? fmtRange(d.gustMax, 1) : '–'}</TableCell>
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
      <Table dense>
        <TableHeader>
          <TableRow>
            <TableHead>Aeg</TableHead>
            <TableHead className="max-[561px]:hidden">Pritsimiseks</TableHead>
            <TableHead numeric>°C</TableHead>
            <TableHead numeric className="max-[561px]:whitespace-normal">mm</TableHead>
            <TableHead numeric className="max-[561px]:whitespace-normal">Tuul, m/s</TableHead>
            <TableHead numeric className="max-[561px]:whitespace-normal">Puhang, m/s</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {day.hours.map((h, i) => (
            <TableRow key={hourRowKey(h.time, i)} tone={h.ok ? 'success' : undefined}>
              <TableCell>
                {h.time}
                {/* Telefonis veergu „Pritsimiseks“ pole (ruumi vähe): sobiv tund on märgitud rea värvi ja linnukesega */}
                {h.ok && <Check size={12} className="ml-1 hidden align-[-1px] text-success-text max-[561px]:inline" aria-hidden="true" />}
                {h.ok && <span className="sr-only hidden max-[561px]:inline">sobib</span>}
              </TableCell>
              <TableCell className="max-[561px]:hidden">
                {h.ok ? <Badge tone="success"><Check size={12} aria-hidden="true" />sobib</Badge> : <span className="text-subtle">–</span>}
              </TableCell>
              <TableCell numeric className="num">{fmtRange(h.tempC, 1)}</TableCell>
              <TableCell numeric className="num">{fmtRange(h.precipMm, 1)}</TableCell>
              <TableCell numeric className="num">{fmtRange(h.windMs, 1)}</TableCell>
              <TableCell numeric className="num">{h.gustMs ? fmtRange(h.gustMs, 1) : '–'}</TableCell>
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
  const nightNote = pollinatorNightNote(block.nightOnlyProducts);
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

      {nightNote && <Alert tone="warning">{nightNote}</Alert>}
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
