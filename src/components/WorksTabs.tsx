// src/components/WorksTabs.tsx — Põllutööd: „Tööd“ (tahvel) | „PRIA“ (e-põlluraamatusse saatmine).
import { lazy, Suspense, type ReactNode } from 'react';
import type { AuthUser } from '../types/auth';
import { Tabs, TabsList, TabsTrigger } from './ui';
import { belowHeaderHeightClass } from './ui/variants';

const PriaExportView = lazy(() => import('./pria/PriaExportView').then((m) => ({ default: m.PriaExportView })));

export type WorksTab = 'board' | 'pria';

// Tahvel jääb PRIA vahelehel peidetult alles: PRIA vaatest avatud töö aken (tahvli oma) avaneb otse PRIA vaate peal.
export function WorksTabs({ board, tab, onTabChange, year, availableYears, onSelectYear, onOpenWork, priaReloadKey = 0, user, onUserChange }: {
  board: ReactNode; tab: WorksTab; onTabChange: (t: WorksTab) => void; priaReloadKey?: number;
  year: number; availableYears: number[]; onSelectYear: (y: number) => void; onOpenWork: (fieldWorkId: string) => void;
  user: AuthUser; onUserChange: (u: AuthUser) => void;
}) {
  // PRIA režiim väljas: vahelehti pole, ainult tahvel (nagu enne PRIA ekspordi lisamist).
  if (!user.priaEnabled) return <>{board}</>;
  // Vahelehe riba võtab osa kõrgusest: sisu (tahvel / PRIA vaade) täidab ülejäänu (nende oma fikseeritud kõrgus kirjutatakse üle).
  return (
    <div className={`flex flex-col overflow-hidden bg-background ${belowHeaderHeightClass}`}>
      <Tabs activationMode="manual" value={tab} onValueChange={(v) => onTabChange(v as WorksTab)} className="shrink-0 px-4 pt-2">
        <TabsList>
          <TabsTrigger value="board">Tööd</TabsTrigger>
          <TabsTrigger value="pria">PRIA</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex min-h-0 flex-1 flex-col [&>*]:!h-auto [&>*]:min-h-0 [&>*]:flex-1">
        <div className={tab === 'board' ? 'flex min-h-0 flex-1 flex-col [&>*]:!h-auto [&>*]:min-h-0 [&>*]:flex-1' : 'hidden'}>{board}</div>
        {tab === 'pria' && (
          <Suspense fallback={null}>
            <PriaExportView year={year} availableYears={availableYears} onSelectYear={onSelectYear} user={user} onUserChange={onUserChange}
              onOpenWork={onOpenWork} reloadKey={priaReloadKey} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
