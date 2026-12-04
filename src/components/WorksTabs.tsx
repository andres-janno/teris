// src/components/WorksTabs.tsx — Põllutööd: „Tööd“ (tahvel) | „PRIA“ (e-põlluraamatusse saatmine).
import { lazy, Suspense, useState, type ReactNode } from 'react';
import type { AuthUser } from '../types/auth';
import { Tabs, TabsList, TabsTrigger } from './ui';
import { belowHeaderHeightClass } from './ui/variants';

const PriaExportView = lazy(() => import('./pria/PriaExportView').then((m) => ({ default: m.PriaExportView })));

export function WorksTabs({ board, year, availableYears, onSelectYear, onOpenWork, user, onUserChange }: {
  board: ReactNode; year: number; availableYears: number[]; onSelectYear: (y: number) => void; onOpenWork: (fieldWorkId: string) => void;
  user: AuthUser; onUserChange: (u: AuthUser) => void;
}) {
  const [tab, setTab] = useState<'board' | 'pria'>('board');
  // PRIA režiim väljas: vahelehti pole, ainult tahvel (nagu enne PRIA ekspordi lisamist).
  if (!user.priaEnabled) return <>{board}</>;
  // Vahelehe riba võtab osa kõrgusest: sisu (tahvel / PRIA vaade) täidab ülejäänu (nende oma fikseeritud kõrgus kirjutatakse üle).
  return (
    <div className={`flex flex-col overflow-hidden bg-background ${belowHeaderHeightClass}`}>
      <Tabs activationMode="manual" value={tab} onValueChange={(v) => setTab(v as 'board' | 'pria')} className="shrink-0 px-4 pt-2">
        <TabsList>
          <TabsTrigger value="board">Tööd</TabsTrigger>
          <TabsTrigger value="pria">PRIA</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex min-h-0 flex-1 flex-col [&>*]:!h-auto [&>*]:min-h-0 [&>*]:flex-1">
        {tab === 'board' && board}
        {tab === 'pria' && (
          <Suspense fallback={null}>
            <PriaExportView year={year} availableYears={availableYears} onSelectYear={onSelectYear} user={user} onUserChange={onUserChange}
              onOpenWork={(id) => { setTab('board'); onOpenWork(id); }} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
