// src/components/ppp/PppCropLabelsSelect.tsx — kultuuri vaste taimekaitseregistri kultuuridega (tühi = automaatne)
import React, { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Badge, Button, FilterClear, Input, cn } from "../ui";

type Props = { value: string[]; onChange: (v: string[]) => void; auto: string[]; all: string[] };

export function PppCropLabelsSelect({ value, onChange, auto, all }: Props) {
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const options = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // tühja otsinguga näita ainult soovitusi
    const pool = all.filter((l) => !value.includes(l) && (needle ? l.toLowerCase().includes(needle) : auto.includes(l)));
    // automaatsed soovitused ülal
    return [...pool.filter((l) => auto.includes(l)), ...pool.filter((l) => !auto.includes(l))].slice(0, 30);
  }, [all, auto, value, q]);
  const open = !!(q.trim() || auto.some((l) => !value.includes(l)));
  const pick = (l: string) => { onChange([...value, l]); setQ(""); setHi(0); };
  // Enter ei tohi kultuuri vormi salvestada; nooled liigutavad esiletõstetud valikut
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); if (open && options[hi]) pick(options[hi]); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, options.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
  };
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
          <FilterClear active={q !== ""} onClear={() => { setQ(""); setHi(0); }}>
            <Input id="crop-ppp-labels" type="text" start={<Search size={14} />} value={q} placeholder="Otsi registri kultuuri" aria-label="Otsi registri kultuuri"
              onChange={(e) => { setQ(e.target.value); setHi(0); }} onKeyDown={onKeyDown} />
          </FilterClear>
          {open && (
            <ul className="max-h-40 overflow-auto text-sm">
              {options.map((l, i) => (
                <li key={l}><Button type="button" variant="plain" className={cn("rounded-sm px-2 py-1 hover:bg-muted", i === hi && "bg-muted")} onClick={() => pick(l)}>{l}{auto.includes(l) ? " · soovitus" : ""}</Button></li>
              ))}
              {!options.length && <li className="px-2 py-1 text-muted-foreground">Midagi ei leitud</li>}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
