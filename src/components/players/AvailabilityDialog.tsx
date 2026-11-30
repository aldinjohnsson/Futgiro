import { useState, type FormEvent } from 'react';
import { Loader2, X } from 'lucide-react';
import FormField, { INPUT_CLASS } from '@/components/common/FormField';
import ModalShell from '@/components/common/ModalShell';
import { buildAvailabilityWindow, formatAvailabilityWindow, isAvailabilityActive, todayIso } from '@/lib/profileOptions';
import type { AccountProfile } from '@/types/futgiro';

type AvailabilityDialogProps = {
  profile: AccountProfile;
  isBusy: boolean;
  error: string | null;
  onConfirm: (window: { from: Date; until: Date }) => void;
  onStop: () => void;
  onClose: () => void;
};

const pad = (value: number) => String(value).padStart(2, '0');
const toTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
const toDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export default function AvailabilityDialog({ profile, isBusy, error, onConfirm, onStop, onClose }: AvailabilityDialogProps) {
  const titleId = 'availability-dialog-title';
  const active = isAvailabilityActive(profile);
  const currentFrom = active && profile.availableFrom ? new Date(profile.availableFrom) : null;
  const currentUntil = active && profile.availableUntil ? new Date(profile.availableUntil) : null;

  const [day, setDay] = useState(currentFrom ? toDay(currentFrom) : todayIso());
  const [fromTime, setFromTime] = useState(currentFrom ? toTime(currentFrom) : '17:00');
  const [untilTime, setUntilTime] = useState(currentUntil ? toTime(currentUntil) : '23:00');
  const [localError, setLocalError] = useState<string | null>(null);

  const window = buildAvailabilityWindow(day, fromTime, untilTime);
  const preview = window ? formatAvailabilityWindow(window.from.toISOString(), window.until.toISOString()) : null;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!window) {
      setLocalError('Preencha o dia e os horários.');
      return;
    }
    if (window.until.getTime() <= Date.now()) {
      setLocalError('Esse horário já passou. Escolha um horário futuro ou outro dia.');
      return;
    }
    if (window.until.getTime() - window.from.getTime() > 48 * 60 * 60 * 1000) {
      setLocalError('O horário pode ter no máximo 48 horas.');
      return;
    }
    setLocalError(null);
    onConfirm(window);
  };

  const shownError = localError ?? error;

  return (
    <ModalShell titleId={titleId} onClose={onClose}>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div>
          <h2 id={titleId} className="text-xl font-extrabold text-navy-900">
            Estou disponível pra jogo
          </h2>
          <p className="mt-1 text-sm text-navy-500">Diga em que horário você topa jogar. Passou desse horário, você sai da busca.</p>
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

      <form onSubmit={handleSubmit} className="flex flex-col gap-5 overflow-y-auto p-5 sm:p-6" noValidate>
        <FormField label="Dia" htmlFor="availability-day">
          <input
            id="availability-day"
            type="date"
            className={INPUT_CLASS}
            value={day}
            min={todayIso()}
            onChange={(event) => setDay(event.target.value)}
            disabled={isBusy}
          />
        </FormField>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Das" htmlFor="availability-from">
            <input
              id="availability-from"
              type="time"
              className={INPUT_CLASS}
              value={fromTime}
              onChange={(event) => setFromTime(event.target.value)}
              disabled={isBusy}
            />
          </FormField>
          <FormField label="Até às" htmlFor="availability-until">
            <input
              id="availability-until"
              type="time"
              className={INPUT_CLASS}
              value={untilTime}
              onChange={(event) => setUntilTime(event.target.value)}
              disabled={isBusy}
            />
          </FormField>
        </div>

        {preview && (
          <p className="rounded-xl bg-pitch-50 px-4 py-3 text-sm font-semibold text-pitch-800 ring-1 ring-pitch-200">
            Você aparece como disponível {preview}.
          </p>
        )}
        <p className="text-xs text-navy-500">
          Se aceitar uma partida dentro desse horário, você continua disponível para outras que não batam com ela.
        </p>

        {shownError && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {shownError}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="submit"
            disabled={isBusy}
            className="flex items-center justify-center gap-2 rounded-xl bg-pitch-500 px-6 py-3 text-sm font-bold text-navy-900 transition-colors hover:bg-pitch-400 disabled:opacity-60"
          >
            {isBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {active ? 'Atualizar horário' : 'Ficar disponível'}
          </button>
          {active && (
            <button
              type="button"
              onClick={onStop}
              disabled={isBusy}
              className="rounded-xl bg-navy-50 px-6 py-3 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100 disabled:opacity-60"
            >
              Parar de ficar disponível
            </button>
          )}
        </div>
      </form>
    </ModalShell>
  );
}
