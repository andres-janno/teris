// src/components/MorningSummaryView.tsx — „Hommikune kokkuvõte“: hoiatused, ilm ja pritsimisaknad, tänased/hilinenud tööd, eile tehtud.
// Avaneb päise nupust „Täna“ ja e-kirja lingist `/#summary`; kokkuvõte koostatakse serveris iga kord värskelt.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Sun, TriangleAlert } from 'lucide-react';
import { api } from '../services/api';
import { formatDateRange, formatDateTimeTallinn } from '../services/dateFormat';
import { formatQty } from '../services/units';
import type { BlockResult, MorningSummary, SummaryLink, WorkRow } from '../types/morning';
import { Alert, Badge, Button, Card, PageHeader, SectionTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from './ui';
import { boardBodyClass, boardContentClass, boardMainClass, boardViewClass } from './ui/variants';
import { WeatherSection } from './morning/WeatherSection';
import { createRequestGuard } from './morning/requestGuard';
import { openFieldFromRow } from './morning/fieldLink';
import { WARNINGS_EMPTY_TEXT, WORKS_EMPTY_TEXT, yesterdayEmptyText, yesterdayTitle } from './morning/morningFormat';

const EMPTY_FAILED = 'Seda osa ei õnnestunud koostada';
const FLEET_LINK: SummaryLink = { kind: 'fleet' };
// Kõrvuti alles siis, kui tööde tabel (~585px) mahub poolele laiusele
const twoColumnClass = 'grid grid-cols-2 gap-3 max-[1281px]:grid-cols-1';

/** Ühe ploki kaart: ebaõnnestunud plokk näitab teadet, mitte tühja kaarti. */
function Block<T>({ title, result, className, children }: { title: string; result: BlockResult<T>; className?: string; children: (d: T) => React.ReactNode }) {
  return (
    <Card className={cn('flex min-w-0 flex-col gap-2', className)}>
      <h3 className="m-0 text-base font-semibold">{title}</h3>
      {result.ok ? children(result.data) : <Alert tone="warning">{result.message || EMPTY_FAILED}</Alert>}
    </Card>
  );
}

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="m-0 text-sm text-muted-foreground">{children}</p>;

/** Tekst, mis viib lingi kaudu rakenduse kohta; lingita rida on lihttekst. */
function Linked({ link, onNavigate, children }: { link: SummaryLink | null; onNavigate: (l: SummaryLink) => void; children: React.ReactNode }) {
  if (!link) return <>{children}</>;
  return <Button variant="link" size="inline" className="text-left text-inherit" onClick={() => onNavigate(link)}>{children}</Button>;
}

/** Põllunimi, mis avab põllu (rea klõps ehk töö ei käivitu); ilma põllutunnuseta lihttekst. */
function FieldName({ fieldId, name, onNavigate }: { fieldId: number | null; name: string; onNavigate: (l: SummaryLink) => void }) {
  if (fieldId === null) return <>{name}</>;
  return (
    <Button type="button" variant="link" size="inline" className="text-left text-inherit" onClick={(e) => openFieldFromRow(e, fieldId, onNavigate)}>
      {name}
    </Button>
  );
}

/** Telefonis (kuni 561 px) on tabeli asemel kaardid: kõik väärtused nähtavad ilma külgkeritamiseta; kaardi klõps, põllulink ja klaviatuur töötavad nagu tabeli real. */
const phoneListClass = 'hidden flex-col gap-2 max-[721px]:flex';
function PhoneCard({ onClick, head, sub, values }: { onClick: () => void; head: React.ReactNode; sub?: React.ReactNode; values: [string, React.ReactNode][] }) {
  return (
    <Card variant="tile" padding="sm" interactive onClick={onClick} className="text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">{head}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
      <dl className="m-0 mt-1.5 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-xs">
        {values.map(([label, v]) => (
          <React.Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="num m-0 text-right">{v}</dd>
          </React.Fragment>
        ))}
      </dl>
    </Card>
  );
}

function workLink(w: WorkRow): SummaryLink { return { kind: 'work', workId: w.workId, year: w.year }; }

function WorksTable({ rows, label, tone, onNavigate }: { rows: WorkRow[]; label: string; tone: 'info' | 'danger' | 'neutral'; onNavigate: (l: SummaryLink) => void }) {
  return (
    <>
      {rows.map((w) => (
        <TableRow key={`${label}-${w.workId}-${w.fieldId}`} onClick={() => onNavigate(workLink(w))}>
          <TableCell><Badge tone={tone}>{label}</Badge></TableCell>
          <TableCell><FieldName fieldId={w.fieldId} name={w.fieldName} onNavigate={onNavigate} /></TableCell>
          <TableCell wrap>
            {w.workName}
            {w.products.length > 0 && <span className="block text-xs text-muted-foreground">{w.products.join(', ')}</span>}
          </TableCell>
          <TableCell numeric className="num">{w.areaHa !== null ? formatQty(w.areaHa) : '–'}</TableCell>
          <TableCell numeric className="num">{formatQty(w.doneHa)}</TableCell>
          <TableCell>{w.planFrom ? formatDateRange(w.planFrom, w.planTo) : '–'}</TableCell>
          <TableCell numeric className="num">{w.daysLate ? w.daysLate : '–'}</TableCell>
        </TableRow>
      ))}
    </>
  );
}

function WorkCards({ rows, label, tone, onNavigate }: { rows: WorkRow[]; label: string; tone: 'info' | 'danger' | 'neutral'; onNavigate: (l: SummaryLink) => void }) {
  return (
    <>
      {rows.map((w) => (
        <PhoneCard
          key={`${label}-${w.workId}-${w.fieldId}`}
          onClick={() => onNavigate(workLink(w))}
          head={<><Badge tone={tone}>{label}</Badge><FieldName fieldId={w.fieldId} name={w.fieldName} onNavigate={onNavigate} /></>}
          sub={<><span className="text-sm text-foreground">{w.workName}</span>{w.products.length > 0 && <span className="block">{w.products.join(', ')}</span>}</>}
          values={[
            ['Pind, ha', w.areaHa !== null ? formatQty(w.areaHa) : '–'],
            ['Tehtud, ha', formatQty(w.doneHa)],
            ['Plaan', w.planFrom ? formatDateRange(w.planFrom, w.planTo) : '–'],
            ['Hilinenud, p', w.daysLate ? w.daysLate : '–']
          ]}
        />
      ))}
    </>
  );
}

/** refreshKey: kui see muutub (töö või põllu aken suleti/salvestati), laetakse kokkuvõte vaikselt uuesti; vana sisu jääb nähtavale. */
export function MorningSummaryView({ onNavigate, refreshKey = 0 }: { onNavigate: (link: SummaryLink) => void; refreshKey?: number }) {
  const [data, setData] = useState<MorningSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const guardRef = useRef(createRequestGuard());

  // Hilinenud vastus (vana päring) ignoreeritakse; vana kokkuvõte jääb nähtavale kuni uus tuleb
  const load = useCallback(() => {
    const guard = guardRef.current;
    const id = guard.next();
    setLoading(true);
    setError(null);
    api.getMorningSummary()
      .then((r) => { if (guard.isCurrent(id)) setData(r); })
      .catch((e: Error) => { if (guard.isCurrent(id)) setError(e.message || 'Hommikuse kokkuvõtte laadimine ebaõnnestus'); })
      .finally(() => { if (guard.isCurrent(id)) setLoading(false); });
  }, []);
  useEffect(() => {
    load();
    return () => guardRef.current.invalidate();
  }, [load, refreshKey]);

  return (
    <div className={boardViewClass}>
      <main className={boardMainClass}>
        <PageHeader
          icon={<Sun />}
          title="Hommikune kokkuvõte"
          helpKey="summary.overview"
          subtitle={data ? (
            <>
              <p>Seisuga {formatDateTimeTallinn(data.asOf)}</p>
              {data.tenantName && <p className="mt-0.5 text-xs leading-natural">{data.tenantName}</p>}
            </>
          ) : undefined}
          actions={(
            <Button variant="secondary" onClick={load} disabled={loading} aria-busy={loading}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
              Värskenda
            </Button>
          )}
        />

        <div className={boardBodyClass}>
          <div className={boardContentClass}>
            {error && <Alert tone="error" role="alert">{error}</Alert>}
            {!data && loading && <Alert tone="info" role="status">Kokkuvõtet koostatakse…</Alert>}

            {data && (
              <>
                <Block title="Hoiatused" result={data.warnings}>
                  {(w) => (
                    w.rows.length === 0 && !w.hidden ? <Empty>{WARNINGS_EMPTY_TEXT}</Empty> : (
                      <div className="flex flex-col gap-2">
                        {w.rows.map((r, i) => (
                          <Alert key={`${r.code}-${i}`} tone={r.severity === 'error' ? 'error' : 'warning'}>
                            <TriangleAlert size={16} className="shrink-0" aria-hidden="true" />
                            <Badge tone={r.severity === 'error' ? 'danger' : 'warning'} className="shrink-0">{r.severity === 'error' ? 'Viga' : 'Hoiatus'}</Badge>
                            <span className="min-w-0 flex-1"><Linked link={r.link} onNavigate={onNavigate}>{r.text}</Linked></span>
                          </Alert>
                        ))}
                        {w.hidden > 0 && <Empty>… ja veel {w.hidden}</Empty>}
                      </div>
                    )
                  )}
                </Block>

                <Block title="Ilm ja pritsimisaknad" result={data.weather}>
                  {(b) => <WeatherSection block={b} today={data.today} />}
                </Block>

                <div className={twoColumnClass}>
                  <Block title="Tänased ja hilinenud tööd" result={data.works}>
                    {(w) => {
                      const none = !w.today.length && !w.late.length && !w.inProgress.length;
                      return (
                        <>
                          {none ? <Empty>{WORKS_EMPTY_TEXT}</Empty> : (
                            <>
                            <div className={phoneListClass} data-testid="work-cards">
                              <WorkCards rows={w.today} label="Täna" tone="info" onNavigate={onNavigate} />
                              <WorkCards rows={w.late} label="Hilinenud" tone="danger" onNavigate={onNavigate} />
                              <WorkCards rows={w.inProgress} label="Pooleli" tone="neutral" onNavigate={onNavigate} />
                            </div>
                            <Table dense containerClassName="max-[721px]:hidden">
                              <TableHeader>
                                <TableRow>
                                  <TableHead>Olek</TableHead>
                                  <TableHead>Põld</TableHead>
                                  <TableHead>Töö</TableHead>
                                  <TableHead numeric>Pind, ha</TableHead>
                                  <TableHead numeric>Tehtud, ha</TableHead>
                                  <TableHead>Plaan</TableHead>
                                  <TableHead numeric>Hilinenud, p</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                <WorksTable rows={w.today} label="Täna" tone="info" onNavigate={onNavigate} />
                                <WorksTable rows={w.late} label="Hilinenud" tone="danger" onNavigate={onNavigate} />
                                <WorksTable rows={w.inProgress} label="Pooleli" tone="neutral" onNavigate={onNavigate} />
                              </TableBody>
                            </Table>
                            </>
                          )}
                          {w.olderLate > 0 && <Empty>{w.olderLate} vanemat tööd ootab</Empty>}
                        </>
                      );
                    }}
                  </Block>

                  <Block title={yesterdayTitle(data.yesterday.ok ? data.yesterday.data : data.range)} result={data.yesterday}>
                    {(y) => {
                      const nothing = !y.entries.length && !(y.trips?.length) && !y.checks.length && !y.hiddenChecks;
                      return nothing ? <Empty>{yesterdayEmptyText(y)}</Empty> : (
                        <div className="flex min-w-0 flex-col gap-3">
                          {y.entries.length > 0 && (
                            <Table dense>
                              <TableHeader>
                                <TableRow>
                                  <TableHead>Põld</TableHead>
                                  <TableHead>Töö</TableHead>
                                  <TableHead numeric>Pind, ha</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {y.entries.map((e, i) => (
                                  <TableRow key={`${e.workId}-${i}`} onClick={() => onNavigate({ kind: 'work', workId: e.workId, year: e.year })}>
                                    <TableCell><FieldName fieldId={e.fieldId} name={e.fieldName} onNavigate={onNavigate} /></TableCell>
                                    <TableCell wrap>
                                      {e.workName}
                                      {e.materials.length > 0 && <span className="block text-xs text-muted-foreground">{e.materials.join(', ')}</span>}
                                    </TableCell>
                                    <TableCell numeric className="num">{e.areaHa !== null ? formatQty(e.areaHa) : '–'}</TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          )}
                          {y.trips && y.trips.length > 0 && (
                            <div>
                              <SectionTitle>Sõidud</SectionTitle>
                              <div className={phoneListClass} data-testid="trip-cards">
                                {y.trips.map((t) => (
                                  <PhoneCard
                                    key={t.vehicle}
                                    onClick={() => onNavigate(FLEET_LINK)}
                                    head={t.vehicle}
                                    values={[
                                      ['Sõite', t.trips],
                                      ['Km', formatQty(t.km)],
                                      ['Tunde', formatQty(t.hours)],
                                      ['Põllul, ha', t.fieldHa !== null ? formatQty(t.fieldHa) : '–'],
                                      ['Kütus, l', t.fuelL !== null ? formatQty(t.fuelL) : '–']
                                    ]}
                                  />
                                ))}
                              </div>
                              <Table dense containerClassName="max-[721px]:hidden">
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>Sõiduk</TableHead>
                                    <TableHead numeric>Sõite</TableHead>
                                    <TableHead numeric>Km</TableHead>
                                    <TableHead numeric>Tunde</TableHead>
                                    <TableHead numeric>Põllul, ha</TableHead>
                                    <TableHead numeric>Kütus, l</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {y.trips.map((t) => (
                                    <TableRow key={t.vehicle} onClick={() => onNavigate(FLEET_LINK)}>
                                      <TableCell>{t.vehicle}</TableCell>
                                      <TableCell numeric className="num">{t.trips}</TableCell>
                                      <TableCell numeric className="num">{formatQty(t.km)}</TableCell>
                                      <TableCell numeric className="num">{formatQty(t.hours)}</TableCell>
                                      <TableCell numeric className="num">{t.fieldHa !== null ? formatQty(t.fieldHa) : '–'}</TableCell>
                                      <TableCell numeric className="num">{t.fuelL !== null ? formatQty(t.fuelL) : '–'}</TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>
                          )}
                          {(y.checks.length > 0 || y.hiddenChecks > 0) && (
                            <div>
                              <SectionTitle>Kontrollida</SectionTitle>
                              <ul className="m-0 list-none space-y-1 p-0 text-sm">
                                {y.checks.map((c, i) => (
                                  <li key={`${c.kind}-${i}`}><Linked link={c.link} onNavigate={onNavigate}>{c.text}</Linked></li>
                                ))}
                                {y.hiddenChecks > 0 && <li className="text-muted-foreground">… ja veel {y.hiddenChecks}</li>}
                              </ul>
                            </div>
                          )}
                        </div>
                      );
                    }}
                  </Block>
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
