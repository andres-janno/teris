// src/components/pria/PriaRegistrySelect.tsx — PRIA registri kirje valik (taimekaitsevahendid, väetised, sordid): otsing nime järgi.
import { useEffect, useRef, useState } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { api } from '../../services/api';
import type { PriaRegistryItem, PriaRegistryKind } from '../../types/pria';
import { Badge, Button, FilterClear, Popover, PopoverContent, PopoverTrigger, SearchInput } from '../ui';
import { cn } from '../ui/cn';
import { fieldControlClass, fieldSizeClass } from '../ui/variants';

export type PriaRegistryValue = { id: string; name: string; regNo: string; active?: boolean };

export function PriaRegistrySelect({ kind, value, onChange, id, placeholder = 'Vali registrist…' }: {
  kind: PriaRegistryKind; value: PriaRegistryValue | null; onChange: (v: PriaRegistryValue | null) => void; id?: string; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<PriaRegistryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const reqRef = useRef(0); // hilinenud vastus ei tohi uuemat otsingut üle kirjutada

  useEffect(() => {
    if (!open) return;
    const my = ++reqRef.current;
    setLoading(true);
    const t = setTimeout(() => {
      api.priaRegistry(kind, q.trim())
        .then((r) => { if (my === reqRef.current) { setItems(r); setError(null); } })
        .catch((e) => { if (my === reqRef.current) { setItems([]); setError(e instanceof Error ? e.message : 'PRIA register pole saadaval'); } })
        .finally(() => { if (my === reqRef.current) setLoading(false); });
    }, 250);
    return () => { clearTimeout(t); reqRef.current++; };
  }, [open, q, kind]);

  const pick = (r: PriaRegistryItem) => { onChange({ id: r.id, name: r.name, regNo: r.regNo, active: r.active }); setOpen(false); };

  return (
    <FilterClear fill active={!!value} onClear={() => onChange(null)}>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setQ(''); }}>
        <PopoverTrigger asChild>
          {/* Välimus nagu Select: sama ääris, kõrgus ja kiri; data-slot="select" annab FilterClear-i X-ile koha noole kõrval */}
          <Button
            variant="plain"
            size="md"
            type="button"
            id={id}
            data-slot="select"
            className={cn(fieldControlClass, fieldSizeClass.md, 'flex cursor-pointer items-center justify-between gap-2 text-left font-normal whitespace-nowrap', !value && 'text-subtle')}
          >
            <span className="min-w-0 flex-1 truncate">
              {value ? `${value.name} · nr ${value.regNo}` : placeholder}
              {value?.active === false && <Badge className="ml-2" tone="warning">registrist väljas</Badge>}
            </span>
            <ChevronsUpDown size={14} className="shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-96 max-w-[90vw]">
          <SearchInput autoFocus value={q} onChange={setQ} placeholder="Otsi nime järgi" aria-label="Otsi registrist" />
          <div className="mt-2 flex max-h-72 flex-col overflow-y-auto">
            {error && <p className="p-2 text-sm text-destructive">{error}</p>}
            {!error && !loading && items.length === 0 && <p className="p-2 text-sm text-muted-foreground">Registrist ei leitud ühtegi kirjet</p>}
            {items.map((r) => (
              <Button key={r.id} variant="plain" size="inline" type="button" onClick={() => pick(r)} className="flex flex-col items-start gap-0.5 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted">
                <span>
                  {r.name} · nr {r.regNo}
                  {!r.active && <Badge className="ml-2" tone="warning">registrist väljas</Badge>}
                </span>
                {r.detail && <span className="text-2xs text-subtle">{r.detail}</span>}
              </Button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </FilterClear>
  );
}
