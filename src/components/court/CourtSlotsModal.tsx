import { useState, type FormEvent } from 'react';
import { Clock, Loader2, Plus, X } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import { WEEKDAY_NAMES, WEEKDAY_SHORT_NAMES } from '@/lib/format';
import { addCourtSlots, CourtServiceError, removeCourtSlot } from '@/services/courtService';
import type { Court } from '@/types/futgiro';

type CourtSlotsModalProps = {
  court: Court;
  onClose: () => void;
  onChanged: () => void;
};

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const INPUT_CLASS =
  'w-full rounded-xl border border-navy-200 bg-white px-4 py-3 text-sm text-navy-900 transition-colors focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-200';

export default function CourtSlotsModal({ court, onClose, onChanged }: CourtSlotsModalProps) {
  const [startTime, setStartTime] = useState('18:00');
  const [times, setTimes] = useState<string[]>([]);
  const [days, setDays] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const runAction = async (action: () => Promise<void>, fallbackMessage: string) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (caught) {
      setError(caught instanceof CourtServiceError ? caught.message : fallbackMessage);
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddTime = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!startTime) {
      setError('Escolha o horário de início.');
      return;
    }
    setError(null);
    setTimes((current) => (current.includes(startTime) ? current : [...current, startTime].sort()));
  };

  const handleApply = () => {
    if (times.length === 0) {
      setError('Inclua pelo menos um horário na lista.');
      return;
    }
    if (days.length === 0) {
      setError('Escolha os dias em que a quadra abre.');
      return;
    }
    void runAction(async () => {
      await addCourtSlots(court.id, days, times);
      setTimes([]);
      setDays([]);
    }, 'Não foi possível salvar os horários.');
  };

  const handleRemove = (slotId: string) => {
    void runAction(() => removeCourtSlot(slotId), 'Não foi possível remover o horário.');
  };

  const titleId = 'court-slots-title';

  return (
    <ModalShell titleId={titleId} onClose={onClose}>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div className="min-w-0">
          <h2 id={titleId} className="text-xl font-extrabold text-navy-900">
            Horários da quadra
          </h2>
          <p className="mt-1 truncate text-sm text-navy-500">{court.name}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 transition-colors hover:bg-navy-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col gap-6 overflow-y-auto p-5 sm:p-6">
        <section className="flex flex-col gap-4 rounded-2xl bg-navy-50 p-4" aria-label="Cadastrar horários">
          <p className="text-sm text-navy-700">
            Cadastre os horários <strong>uma vez</strong> e escolha os dias em que a quadra abre. Eles valem para
            todas as datas, toda semana, sem prazo. Domingos e feriados você controla em "Regras da quadra".
          </p>

          <form onSubmit={handleAddTime} className="flex flex-col gap-2" noValidate>
            <label htmlFor="slot-time" className="text-sm font-bold text-navy-800">
              Horários de início
            </label>
            <div className="flex gap-2">
              <input id="slot-time" type="time" className={INPUT_CLASS} value={startTime} onChange={(event) => setStartTime(event.target.value)} />
              <button
                type="submit"
                className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-navy-800 ring-1 ring-navy-200 transition-colors hover:bg-navy-100"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Incluir
              </button>
            </div>
            {times.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {times.map((time) => (
                  <li key={time} className="flex items-center gap-2 rounded-lg bg-pitch-50 py-1.5 pl-3 pr-1.5 text-xs font-bold text-pitch-800 ring-1 ring-pitch-100">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {time}
                    <button
                      type="button"
                      onClick={() => setTimes((current) => current.filter((item) => item !== time))}
                      aria-label={`Tirar ${time} da lista`}
                      className="flex h-5 w-5 items-center justify-center rounded-md hover:bg-pitch-200"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-bold text-navy-800">Dias em que abre</legend>
            <div className="flex flex-wrap gap-2">
              {WEEKDAY_ORDER.map((day) => {
                const checked = days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => setDays((current) => (checked ? current.filter((item) => item !== day) : [...current, day]))}
                    className={`rounded-xl px-3.5 py-2 text-sm font-bold transition-colors ${
                      checked ? 'bg-navy-900 text-white' : 'bg-white text-navy-700 ring-1 ring-navy-200 hover:bg-navy-100'
                    }`}
                  >
                    {WEEKDAY_SHORT_NAMES[day]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <button
            type="button"
            onClick={handleApply}
            disabled={isBusy}
            className="flex items-center justify-center gap-2 rounded-xl bg-pitch-500 px-5 py-3 text-sm font-bold text-navy-900 transition-colors hover:bg-pitch-400 disabled:opacity-60 sm:self-end"
          >
            {isBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Aplicar {times.length > 0 && days.length > 0 ? `(${times.length} horário(s) × ${days.length} dia(s))` : ''}
          </button>
        </section>

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        )}

        {court.slots.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-navy-200 p-6 text-center text-sm text-navy-500">
            Nenhum horário cadastrado. Inclua os horários acima e escolha os dias em que a quadra abre.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {WEEKDAY_ORDER.map((day) => {
              const daySlots = court.slots.filter((slot) => slot.weekday === day);
              if (daySlots.length === 0) return null;
              return (
                <div key={day} className="flex flex-col gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-navy-500">{WEEKDAY_SHORT_NAMES[day]} · {WEEKDAY_NAMES[day]}</h3>
                  <ul className="flex flex-wrap gap-2">
                    {daySlots.map((slot) => (
                      <li
                        key={slot.id}
                        className="flex items-center gap-2 rounded-lg bg-pitch-50 py-1.5 pl-3 pr-1.5 text-xs font-bold text-pitch-800 ring-1 ring-pitch-100"
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {slot.startTime}
                        <button
                          type="button"
                          onClick={() => handleRemove(slot.id)}
                          disabled={isBusy}
                          aria-label={`Remover horário ${slot.startTime}`}
                          className="flex h-5 w-5 items-center justify-center rounded-md text-pitch-800 transition-colors hover:bg-pitch-200 disabled:opacity-50"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalShell>
  );
}