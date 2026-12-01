import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, ScrollText, X } from 'lucide-react';
import FormField, { INPUT_CLASS } from '@/components/common/FormField';
import ModalShell from '@/components/common/ModalShell';
import {
  fetchRecurringTerm,
  requestRecurring,
  RulesServiceError,
  type RecurringTerm,
} from '@/services/calendarRulesService';

type RecurringTermModalProps = {
  matchId: string;
  // Example: "toda quinta às 20:00 na Dr Sports".
  summary: string;
  onClose: () => void;
  onRequested: () => void;
};

// The match creator reads the terms, accepts and signs with their full name to ask for a fixed weekly time.
export default function RecurringTermModal({ matchId, summary, onClose, onRequested }: RecurringTermModalProps) {
  const titleId = 'recurring-term-title';
  const [term, setTerm] = useState<RecurringTerm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    let active = true;
    fetchRecurringTerm()
      .then((loaded) => {
        if (active) setTerm(loaded);
      })
      .catch((caught) => {
        if (active) setLoadError(caught instanceof Error ? caught.message : 'Não foi possível carregar o termo.');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accepted) return setError('Marque que leu e concorda com o termo.');
    if (name.trim().length < 5) return setError('Digite seu nome completo para assinar.');
    setIsSending(true);
    setError(null);
    try {
      await requestRecurring(matchId, name.trim());
      onRequested();
    } catch (caught) {
      setError(caught instanceof RulesServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
      setIsSending(false);
    }
  };

  return (
    <ModalShell titleId={titleId} onClose={onClose} persistent>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div>
          <h2 id={titleId} className="flex items-center gap-2 text-xl font-extrabold text-navy-900">
            <ScrollText className="h-5 w-5 text-pitch-700" aria-hidden="true" />
            Pedir horário fixo
          </h2>
          <p className="mt-1 text-sm text-navy-500">Fixo: {summary}. Leia o termo e assine para enviar o pedido à quadra.</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="flex flex-col gap-4 overflow-y-auto p-5 sm:p-6">
        {loadError && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {loadError}
          </p>
        )}
        {!term && !loadError && (
          <p className="flex items-center gap-2 text-sm font-semibold text-navy-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Carregando o termo...
          </p>
        )}
        {term && (
          <>
            <div
              tabIndex={0}
              aria-label="Texto do termo"
              className="max-h-64 overflow-y-auto whitespace-pre-line rounded-2xl bg-navy-50 p-4 text-sm leading-relaxed text-navy-800 ring-1 ring-navy-100"
            >
              {term.body}
            </div>
            <p className="text-xs text-navy-500">Versão do termo: {term.version}</p>

            <label className="flex items-start gap-2 text-sm font-semibold text-navy-800">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-navy-300 text-pitch-600 focus:ring-pitch-500"
              />
              Li o termo e concordo com todas as cláusulas.
            </label>

            <FormField label="Assinatura (seu nome completo)" htmlFor="recurring-signature" hint="Digite igual ao nome do seu cadastro.">
              <input
                id="recurring-signature"
                className={INPUT_CLASS}
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                maxLength={120}
              />
            </FormField>
          </>
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSending || !term}
            className="flex items-center justify-center gap-2 rounded-xl bg-pitch-500 px-6 py-3 text-sm font-bold text-navy-900 shadow-lg shadow-pitch-500/25 hover:bg-pitch-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Assinar e pedir horário fixo
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
