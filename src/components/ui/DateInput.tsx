// src/components/ui/DateInput.tsx — kuupäeva väli eesti vormingus (pp.kk.aaaa) ja eestikeelse kalendrivalijaga.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDate, parseEtDate } from '../../services/dateFormat';
import { usePopupContainer } from './Dialog';
import { Input } from './Input';
import { cn } from './cn';
import { menuContentClass, type FieldSize } from './variants';

interface DateInputProps {
  value: string; // ISO 'YYYY-MM-DD' või ''
  onChange: (iso: string) => void;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  popupPlacement?: 'top' | 'bottom';
  size?: FieldSize;
}

const MONTH_NAMES = [
  'Jaanuar', 'Veebruar', 'Märts', 'Aprill', 'Mai', 'Juuni',
  'Juuli', 'August', 'September', 'Oktoober', 'November', 'Detsember'
];

const WEEK_DAYS = ['E', 'T', 'K', 'N', 'R', 'L', 'P'];

// Peidetud algasend on juba fikseeritud: tavavoos kasvataks kalender mõõtmise ajaks dialoogi,
// keskjoondatud dialoog nihkuks üles ja kalender jääks välja peale vale kõrgusele.
const HIDDEN_POPUP_STYLE: React.CSSProperties = { position: 'fixed', top: 0, left: 0, visibility: 'hidden' };

const toText = (raw: string) => {
  if (!raw) return '';
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(raw)) return raw;
  return formatDate(raw);
};

export const DateInput: React.FC<DateInputProps> = ({
  value,
  onChange,
  className,
  disabled,
  required,
  id,
  popupPlacement = 'bottom',
  size
}) => {
  const popupContainer = usePopupContainer();
  const [text, setText] = useState(toText(value));
  const [invalid, setInvalid] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  // Ankur on välja ümbris (input-group), mitte sisend ise: hüpik joondub kogu välja laiusega.
  const inputRef = useRef<HTMLInputElement>(null);
  const getAnchor = () => inputRef.current?.parentElement ?? null;
  const popupRef = useRef<HTMLDivElement>(null);
  // Kalender kuvatakse body all fikseeritud asendis, et modaali kerimisala seda ei lõikaks
  // ega vormi paigutust ei nihutaks.
  const [popupStyle, setPopupStyle] = useState<React.CSSProperties>(HIDDEN_POPUP_STYLE);

  // Kalendri vaade (aasta ja kuu)
  const [viewDate, setViewDate] = useState(() => {
    if (value && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      const [y, m] = value.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    if (value && /^\d{2}\.\d{2}\.\d{4}/.test(value)) {
      const [, m, y] = value.split('.').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  useEffect(() => {
    setText(toText(value));
    setInvalid(false);
    if (value && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      const [y, m] = value.split('-').map(Number);
      setViewDate({ year: y, month: m - 1 });
    } else if (value && /^\d{2}\.\d{2}\.\d{4}/.test(value)) {
      const [, m, y] = value.split('.').map(Number);
      setViewDate({ year: y, month: m - 1 });
    }
  }, [value]);

  // Sulgemine klikkides väljapoole või Esc vajutusel
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const anchorEl = getAnchor();
      if (anchorEl && !anchorEl.contains(target) && !popupRef.current?.contains(target)) {
        setIsOpen(false);
      }
    };
    // Esc sulgeb ainult kalendri, mitte ümbritsevat akent (window capture jõuab enne dialoogi kuulajaid)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen]);

  // Kalendri asukoht välja suhtes: eelistatud pool, ruumi puudumisel vastaspool; ekraani piires
  useLayoutEffect(() => {
    if (!isOpen) return;
    const place = () => {
      const anchor = getAnchor()?.getBoundingClientRect();
      const popup = popupRef.current;
      if (!anchor || !popup) return;
      const gap = 5;
      const margin = 8;
      const h = popup.offsetHeight;
      const w = popup.offsetWidth;
      const spaceBelow = window.innerHeight - anchor.bottom - gap - margin;
      const spaceAbove = anchor.top - gap - margin;
      const above = popupPlacement === 'top'
        ? spaceAbove >= h || spaceAbove > spaceBelow
        : spaceBelow < h && spaceAbove > spaceBelow;
      const top = above ? Math.max(margin, anchor.top - gap - h) : Math.min(anchor.bottom + gap, window.innerHeight - margin - h);
      const left = Math.min(Math.max(margin, anchor.left), window.innerWidth - margin - w);
      setPopupStyle({ position: 'fixed', top, left, bottom: 'auto' });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [isOpen, popupPlacement, viewDate]);

  useEffect(() => {
    if (!isOpen) setPopupStyle(HIDDEN_POPUP_STYLE);
  }, [isOpen]);

  const commit = (raw: string) => {
    const iso = parseEtDate(raw);
    if (iso === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (iso !== value) onChange(iso);
    else setText(toText(iso));
  };

  const toggleOpen = () => {
    if (disabled) return;
    setIsOpen((prev) => !prev);
  };

  const prevMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setViewDate((prev) => {
      if (prev.month === 0) return { year: prev.year - 1, month: 11 };
      return { year: prev.year, month: prev.month - 1 };
    });
  };

  const nextMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setViewDate((prev) => {
      if (prev.month === 11) return { year: prev.year + 1, month: 0 };
      return { year: prev.year, month: prev.month + 1 };
    });
  };

  const handleSelectDate = (iso: string) => {
    onChange(iso);
    setText(toText(iso));
    setInvalid(false);
    setIsOpen(false); // Sulgub automaatselt valimisel
  };

  const handleToday = (e: React.MouseEvent) => {
    e.stopPropagation();
    const now = new Date();
    const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    handleSelectDate(iso);
  };

  // Kalendri päevade arvutus
  const calendarCells = useMemo(() => {
    const { year, month } = viewDate;
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();
    const startDayIndex = (firstDay.getDay() + 6) % 7; // Esmaspäev = 0

    const cells: Array<{
      day: number;
      isCurrentMonth: boolean;
      iso: string;
      isSelected: boolean;
      isToday: boolean;
    }> = [];

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    // Eelmise kuu lõpupäevad
    const prevMonth = month === 0 ? 11 : month - 1;
    const prevYear = month === 0 ? year - 1 : year;
    for (let i = startDayIndex - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const iso = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        day: d,
        isCurrentMonth: false,
        iso,
        isSelected: iso === value,
        isToday: iso === todayIso
      });
    }

    // Käesoleva kuu päevad
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        day: d,
        isCurrentMonth: true,
        iso,
        isSelected: iso === value,
        isToday: iso === todayIso
      });
    }

    // Järgmise kuu päevad kuni nädala lõpuni
    const nextMonth = month === 11 ? 0 : month + 1;
    const nextYear = month === 11 ? year + 1 : year;
    const targetLength = cells.length <= 35 ? 35 : 42;
    let nextDay = 1;
    while (cells.length < targetLength) {
      const iso = `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-${String(nextDay).padStart(2, '0')}`;
      cells.push({
        day: nextDay,
        isCurrentMonth: false,
        iso,
        isSelected: iso === value,
        isToday: iso === todayIso
      });
      nextDay++;
    }

    return cells;
  }, [viewDate, value]);

  // Vana kalendri välimus (kasutaja soov 2026-11-15). Brauseri nupu vaikeraam/-taust tuleb nullida (preflight'i pole).
  const dayBase = 'inline-flex h-7 items-center justify-center rounded-sm border-0 bg-transparent p-0 text-xs font-medium text-foreground cursor-pointer transition-colors hover:bg-muted';
  const navBtn = 'inline-flex size-6 items-center justify-center rounded-sm border-0 bg-transparent p-0 text-muted-foreground cursor-pointer transition-colors hover:bg-muted hover:text-foreground';

  return (
    <>
      <Input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        placeholder="pp.kk.aaaa"
        size={size}
        className={className}
        value={text}
        disabled={disabled}
        required={required}
        aria-invalid={invalid || undefined}
        title={invalid ? 'Sisesta kuupäev kujul pp.kk.aaaa' : undefined}
        onChange={(e) => {
          setText(e.target.value);
          if (invalid) setInvalid(parseEtDate(e.target.value) === null);
        }}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit((e.target as HTMLInputElement).value);
          }
        }}
        end={
          <button
            type="button"
            className="inline-flex size-6 items-center justify-center rounded-sm border-0 bg-transparent p-0 text-muted-foreground cursor-pointer enabled:hover:text-primary-strong disabled:cursor-default disabled:opacity-60"
            onClick={toggleOpen}
            disabled={disabled}
            tabIndex={-1}
            aria-label="Vali kalendrist"
            title={isOpen ? 'Sulge kalender' : 'Vali kalendrist'}
          >
            <CalendarDays size={15} />
          </button>
        }
      />

      {isOpen && createPortal(
        <div
          ref={popupRef}
          data-slot="date-picker"
          style={popupStyle}
          className={cn(menuContentClass, 'flex w-64 select-none flex-col gap-2 overflow-visible px-3 py-2.5 animate-scale-up')}
          role="dialog"
          aria-label="Kuupäeva valija"
        >
          <div className="flex items-center justify-between border-b border-border pb-1.5">
            <span className="text-sm font-semibold">
              {MONTH_NAMES[viewDate.month]} {viewDate.year}
            </span>
            <div className="flex items-center gap-1">
              <button type="button" className={navBtn} onClick={prevMonth} title="Eelmine kuu" aria-label="Eelmine kuu">
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                className="cursor-pointer rounded-sm border border-border bg-transparent px-1.5 py-0.5 text-2xs font-medium text-muted-foreground transition-colors hover:border-primary hover:bg-muted hover:text-foreground"
                onClick={handleToday}
                title="Vali tänane kuupäev"
              >
                Täna
              </button>
              <button type="button" className={navBtn} onClick={nextMonth} title="Järgmine kuu" aria-label="Järgmine kuu">
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 text-center">
            {WEEK_DAYS.map((wd, idx) => (
              <span key={idx} className="py-0.5 text-2xs font-medium text-subtle">{wd}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {calendarCells.map((cell) => (
              <button
                key={cell.iso}
                type="button"
                className={cn(
                  dayBase,
                  !cell.isCurrentMonth && 'text-subtle opacity-45',
                  cell.isToday && !cell.isSelected && 'font-semibold text-info ring-1 ring-inset ring-info',
                  cell.isSelected && 'bg-primary font-semibold text-white opacity-100 hover:bg-primary'
                )}
                onClick={() => handleSelectDate(cell.iso)}
              >
                {cell.day}
              </button>
            ))}
          </div>
        </div>,
        popupContainer
      )}
    </>
  );
};
