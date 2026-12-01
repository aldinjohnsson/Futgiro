import { useState } from 'react';
import { CalendarClock, ChevronDown, ChevronLeft, ChevronRight, MapPin, Pencil, Star } from 'lucide-react';
import { formatRating, WEEKDAY_NAMES, WEEKDAY_SHORT_NAMES } from '@/lib/format';
import { isCourtOpen, isFixedSlot, type CalendarRules } from '@/lib/calendarRules';
import { buildStartsAt, getBookableSlots, getWeekdayOfDate } from '@/lib/matchSlots';
import type { Court, Match } from '@/types/futgiro';

const toIsoDate = (date: Date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

const addDays = (isoDate: string, amount: number) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
};

const formatShort = (isoDate: string) => `${isoDate.slice(8)}/${isoDate.slice(5, 7)}`;

type CourtCardProps = {
  court: Court;
  // Every booked match, so taken times show as busy.
  matches: Match[];
  rules: CalendarRules;
  canManage: boolean;
  onEdit: (court: Court) => void;
  onManageSlots: (court: Court) => void;
};

export default function CourtCard({ court, matches, rules, canManage, onEdit, onManageSlots }: CourtCardProps) {
  const [showSlots, setShowSlots] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const slotsId = `${court.id}-slots`;

  const todayIso = toIsoDate(new Date());
  const weekStart = addDays(todayIso, -getWeekdayOfDate(todayIso) + weekOffset * 7);
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));

  const freeByDate = new Map<string, string[]>();
  if (showSlots) {
    for (const day of weekDays) {
      freeByDate.set(day, getBookableSlots([court], matches, day, Date.now(), rules).map((slot) => slot.time));
    }
  }

  // Starts on the first day of the week that still has a free time (or today / the first day shown).
  const firstUseful = weekDays.find((day) => day >= todayIso && (freeByDate.get(day)?.length ?? 0) > 0);
  const activeDate =
    selectedDate && weekDays.includes(selectedDate) ? selectedDate : (firstUseful ?? weekDays.find((day) => day >= todayIso) ?? weekDays[0]);

  const dayTimes = court.slots
    .filter((slot) => slot.weekday === getWeekdayOfDate(activeDate))
    .map((slot) => slot.startTime)
    .sort()
    .filter((time) => new Date(buildStartsAt(activeDate, time)).getTime() > Date.now())
    .filter((time) => isCourtOpen(court, activeDate, time, rules))
    .map((time) => ({ time, free: freeByDate.get(activeDate)?.includes(time) ?? false }));

  const goToWeek = (offset: number) => {
    setWeekOffset((current) => Math.max(0, current + offset));
    setSelectedDate(null);
  };

  return (
    <article className="flex flex-col overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-navy-100 transition-shadow duration-300 hover:shadow-lift">
      <div className="relative h-36 overflow-hidden">
        <img src={court.photoUrl} alt={`Quadra ${court.name}`} className="h-full w-full object-cover" />
        {court.rating !== null && (
          <span className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-navy-900">
            <Star className="h-3.5 w-3.5 fill-pitch-500 text-pitch-500" aria-hidden="true" />
            {formatRating(court.rating)}
            <span className="font-medium text-navy-400">({court.reviewCount})</span>
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div>
          <h3 className="text-base font-extrabold text-navy-900">{court.name}</h3>
          <p className="mt-1 text-sm font-semibold text-navy-600">{court.city}</p>
          <p className="mt-1 flex items-start gap-1.5 text-xs text-navy-500">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {court.address}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowSlots((current) => !current)}
          aria-expanded={showSlots}
          aria-controls={slotsId}
          className="mt-auto flex w-full items-center justify-between rounded-xl bg-navy-50 px-4 py-3 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100"
        >
          Ver horários disponíveis
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-300 ${showSlots ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {showSlots && (
          <div id={slotsId} className="animate-fade-in">
            {court.slots.length === 0 ? (
              <p className="text-xs text-navy-500">Nenhum horário cadastrado ainda.</p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => goToWeek(-1)}
                    disabled={weekOffset === 0}
                    aria-label="Semana anterior"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <p className="text-xs font-extrabold text-navy-800">
                    {formatShort(weekDays[0])} a {formatShort(weekDays[6])}
                  </p>
                  <button
                    type="button"
                    onClick={() => goToWeek(1)}
                    aria-label="Próxima semana"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div role="tablist" aria-label="Dias" className="grid grid-cols-7 gap-1">
                  {weekDays.map((day) => {
                    const free = freeByDate.get(day)?.length ?? 0;
                    const selected = day === activeDate;
                    const past = day < todayIso;
                    return (
                      <button
                        key={day}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        disabled={past}
                        onClick={() => setSelectedDate(day)}
                        className={`flex flex-col items-center rounded-xl px-1 py-2 text-[11px] font-bold transition-colors ${
                          selected
                            ? 'bg-navy-900 text-white'
                            : past
                              ? 'text-navy-300'
                              : free > 0
                                ? 'bg-pitch-50 text-pitch-800 ring-1 ring-pitch-100 hover:bg-pitch-100'
                                : 'bg-navy-50 text-navy-400'
                        }`}
                      >
                        <span>{WEEKDAY_SHORT_NAMES[getWeekdayOfDate(day)]}</span>
                        <span className="text-sm">{day.slice(8)}</span>
                        <span className="text-[10px] font-semibold">{past ? '' : free > 0 ? `${free} livre${free > 1 ? 's' : ''}` : 'cheio'}</span>
                      </button>
                    );
                  })}
                </div>

                <div role="tabpanel" className="rounded-xl bg-navy-50 p-3">
                  <p className="mb-2 text-xs font-bold text-navy-600">
                    {WEEKDAY_NAMES[getWeekdayOfDate(activeDate)]}, {formatShort(activeDate)}
                  </p>
                  {dayTimes.length === 0 ? (
                    <p className="text-xs text-navy-500">A quadra não abre neste dia (ou os horários não estão liberados).</p>
                  ) : (
                    <div className="grid grid-cols-4 gap-1.5">
                      {dayTimes.map((item) => (
                        <span
                          key={item.time}
                          className={`flex items-center justify-center rounded-lg px-2 py-1.5 text-xs font-bold ${
                            item.free ? 'bg-white text-pitch-800 ring-1 ring-pitch-100' : 'bg-navy-100 text-navy-400 line-through'
                          }`}
                          title={item.free ? 'Livre' : isFixedSlot(court, activeDate, item.time, rules) ? 'Horário fixo' : 'Já reservado'}
                        >
                          {item.time}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {canManage && (
          <div className="grid grid-cols-2 gap-2 border-t border-navy-100 pt-3">
            <button
              type="button"
              onClick={() => onEdit(court)}
              className="flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-navy-700 transition-colors hover:bg-navy-50"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Editar quadra
            </button>
            <button
              type="button"
              onClick={() => onManageSlots(court)}
              className="flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-pitch-700 transition-colors hover:bg-pitch-50"
            >
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              Gerenciar horários
            </button>
          </div>
        )}
      </div>
    </article>
  );
}