// src/components/ppp/PppCropLabelsSelect.tsx — kultuuri vaste taimekaitseregistri kultuuridega (tühi = automaatne)
import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { Badge, Button, SearchInput } from "../ui";

type Props = { value: string[]; onChange: (v: string[]) => void; auto: string[]; all: string[] };

export function PppCropLabelsSelect({ value, onChange, auto, all }: Props) {
  const [q, setQ] = useState("");
  const options = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // tühja otsinguga näita ainult soovitusi
    const pool = all.filter((l) => !value.includes(l) && (needle ? l.toLowerCase().includes(needle) : auto.includes(l)));
    // automaatsed soovitused ülal
    return [...pool.filter((l) => auto.includes(l)), ...pool.filter((l) => !auto.includes(l))].slice(0, 30);
  }, [all, auto, value, q]);
  const noRegistry = all.length === 0;
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1">
        {value.map((l) => (
          <Badge key={l} tone="info" variant="soft" className="gap-1">
            {l}
            <Button type="button" variant="ghost" size="icon-xs" aria-label={`Eemalda ${l}`} onClick={() => onChange(value.filter((x) => x !== l))}><X className="size-3" /></Button>
          </Badge>
        ))}
        {!value.length && <span className="text-sm text-muted-foreground">Automaatne: {auto.length ? auto.join(", ") : "vaste puudub"}</span>}
      </div>
      {noRegistry ? (
        <span className="text-sm text-muted-foreground">Registri kultuurid pole veel laaditud</span>
      ) : (
        <>
          <SearchInput value={q} onChange={setQ} placeholder="Otsi registri kultuuri" aria-label="Otsi registri kultuuri" />
          {(q.trim() || auto.some((l) => !value.includes(l))) && (
            <ul className="max-h-40 overflow-auto rounded-md border text-sm">
              {options.map((l) => (
                <li key={l}><Button type="button" variant="plain" className="px-2 py-1 hover:bg-muted" onClick={() => { onChange([...value, l]); setQ(""); }}>{l}{auto.includes(l) ? " · soovitus" : ""}</Button></li>
              ))}
              {!options.length && <li className="px-2 py-1 text-muted-foreground">Midagi ei leitud</li>}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
