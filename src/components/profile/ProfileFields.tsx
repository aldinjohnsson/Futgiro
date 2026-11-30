import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import FormField, { INPUT_CLASS } from '@/components/common/FormField';
import {
  CepLookupError,
  FOOT_OPTIONS,
  MIN_BIRTH_DATE,
  POSITION_OPTIONS,
  firstName,
  formatCep,
  lookupCep,
  onlyDigits,
  todayIso,
} from '@/lib/profileOptions';
import type { PlayerPosition, ProfileDetails } from '@/types/futgiro';

type ProfileFieldsProps = {
  values: ProfileDetails;
  onChange: (patch: Partial<ProfileDetails>) => void;
  showPlayerFields: boolean;
  disabled?: boolean;
  idPrefix: string;
  // Rendered between the personal data and the playing data (e-mail and password fields).
  children?: ReactNode;
};

export default function ProfileFields({
  values,
  onChange,
  showPlayerFields,
  disabled = false,
  idPrefix,
  children,
}: ProfileFieldsProps) {
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [cepMessage, setCepMessage] = useState<string | null>(null);
  // The display name follows the first name until the person writes their own.
  const displayNameTouched = useRef(values.displayName.trim() !== '');
  const lookupController = useRef<AbortController | null>(null);

  useEffect(() => () => lookupController.current?.abort(), []);

  const handleFullName = (fullName: string) => {
    onChange(displayNameTouched.current ? { fullName } : { fullName, displayName: firstName(fullName).slice(0, 30) });
  };

  const handleCep = (raw: string) => {
    const cep = formatCep(raw);
    onChange({ cep });
    setCepMessage(null);
    lookupController.current?.abort();
    if (onlyDigits(cep).length !== 8) {
      setIsLookingUp(false);
      return;
    }
    const controller = new AbortController();
    lookupController.current = controller;
    setIsLookingUp(true);
    lookupCep(cep, controller.signal)
      .then((address) => {
        onChange(address);
        document.getElementById(`${idPrefix}-number`)?.focus();
      })
      .catch((caught) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return;
        setCepMessage(caught instanceof CepLookupError ? caught.message : 'Não foi possível buscar o CEP.');
      })
      .finally(() => {
        if (lookupController.current === controller) setIsLookingUp(false);
      });
  };

  const togglePosition = (position: PlayerPosition) => {
    const next = values.positions.includes(position)
      ? values.positions.filter((item) => item !== position)
      : [...values.positions, position];
    onChange({ positions: next });
  };

  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-sm font-bold text-navy-800">Dados pessoais</legend>
        <FormField label="Nome completo" htmlFor={id('full-name')}>
          <input
            id={id('full-name')}
            className={INPUT_CLASS}
            value={values.fullName}
            onChange={(event) => handleFullName(event.target.value)}
            maxLength={80}
            autoComplete="name"
            disabled={disabled}
          />
        </FormField>
        <FormField
          label="Nome de exibição"
          htmlFor={id('display-name')}
          hint="É o nome que os outros jogadores vão ver, no lugar do nome completo."
        >
          <input
            id={id('display-name')}
            className={INPUT_CLASS}
            value={values.displayName}
            onChange={(event) => {
              displayNameTouched.current = true;
              onChange({ displayName: event.target.value });
            }}
            maxLength={30}
            placeholder="Ex.: Carlinhos"
            autoComplete="nickname"
            disabled={disabled}
          />
        </FormField>
        <FormField label="Data de nascimento" htmlFor={id('birth-date')}>
          <input
            id={id('birth-date')}
            type="date"
            className={INPUT_CLASS}
            value={values.birthDate}
            min={MIN_BIRTH_DATE}
            max={todayIso()}
            onChange={(event) => onChange({ birthDate: event.target.value })}
            autoComplete="bday"
            disabled={disabled}
          />
        </FormField>
      </fieldset>

      {children}

      {showPlayerFields && (
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-sm font-bold text-navy-800">Seu jogo</legend>
          <div>
            <p id={id('foot-label')} className="mb-2 text-sm font-semibold text-navy-700">
              Pé dominante
            </p>
            <div role="radiogroup" aria-labelledby={id('foot-label')} className="grid grid-cols-3 gap-2">
              {FOOT_OPTIONS.map((option) => {
                const checked = values.dominantFoot === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    disabled={disabled}
                    onClick={() => onChange({ dominantFoot: option.value })}
                    className={`rounded-xl px-3 py-2.5 text-sm font-bold ring-1 transition-colors disabled:opacity-60 ${
                      checked
                        ? 'bg-pitch-50 text-pitch-800 ring-pitch-400'
                        : 'bg-white text-navy-700 ring-navy-100 hover:ring-navy-300'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p id={id('positions-label')} className="mb-2 text-sm font-semibold text-navy-700">
              Posições <span className="font-normal text-navy-500">(pode escolher mais de uma)</span>
            </p>
            <div role="group" aria-labelledby={id('positions-label')} className="flex flex-wrap gap-2">
              {POSITION_OPTIONS.map((option) => {
                const pressed = values.positions.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={pressed}
                    disabled={disabled}
                    onClick={() => togglePosition(option.value)}
                    className={`rounded-full px-4 py-2 text-sm font-bold ring-1 transition-colors disabled:opacity-60 ${
                      pressed
                        ? 'bg-pitch-50 text-pitch-800 ring-pitch-400'
                        : 'bg-white text-navy-700 ring-navy-100 hover:ring-navy-300'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-sm font-bold text-navy-800">
          Endereço <span className="font-normal text-navy-500">(opcional)</span>
        </legend>
        <FormField label="CEP" htmlFor={id('cep')} hint="Digite o CEP para preencher o endereço automaticamente.">
          <div className="relative">
            <input
              id={id('cep')}
              className={INPUT_CLASS}
              value={values.cep}
              onChange={(event) => handleCep(event.target.value)}
              inputMode="numeric"
              placeholder="00000-000"
              autoComplete="postal-code"
              disabled={disabled}
            />
            {isLookingUp && (
              <Loader2
                className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-navy-400"
                aria-label="Buscando CEP"
              />
            )}
          </div>
        </FormField>
        {cepMessage && (
          <p role="alert" className="-mt-2 text-xs font-semibold text-red-700">
            {cepMessage}
          </p>
        )}
        <FormField label="Rua" htmlFor={id('street')}>
          <input
            id={id('street')}
            className={INPUT_CLASS}
            value={values.street}
            onChange={(event) => onChange({ street: event.target.value })}
            maxLength={120}
            autoComplete="address-line1"
            disabled={disabled}
          />
        </FormField>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Número" htmlFor={id('number')}>
            <input
              id={id('number')}
              className={INPUT_CLASS}
              value={values.addressNumber}
              onChange={(event) => onChange({ addressNumber: event.target.value })}
              maxLength={20}
              disabled={disabled}
            />
          </FormField>
          <FormField label="Complemento" htmlFor={id('complement')}>
            <input
              id={id('complement')}
              className={INPUT_CLASS}
              value={values.complement}
              onChange={(event) => onChange({ complement: event.target.value })}
              maxLength={60}
              autoComplete="address-line2"
              disabled={disabled}
            />
          </FormField>
        </div>
        <FormField label="Bairro" htmlFor={id('neighborhood')}>
          <input
            id={id('neighborhood')}
            className={INPUT_CLASS}
            value={values.neighborhood}
            onChange={(event) => onChange({ neighborhood: event.target.value })}
            maxLength={80}
            disabled={disabled}
          />
        </FormField>
        <div className="grid grid-cols-[1fr_5.5rem] gap-4">
          <FormField label="Cidade" htmlFor={id('city')}>
            <input
              id={id('city')}
              className={INPUT_CLASS}
              value={values.city}
              onChange={(event) => onChange({ city: event.target.value })}
              maxLength={80}
              autoComplete="address-level2"
              disabled={disabled}
            />
          </FormField>
          <FormField label="UF" htmlFor={id('state')}>
            <input
              id={id('state')}
              className={INPUT_CLASS}
              value={values.state}
              onChange={(event) => onChange({ state: event.target.value.toUpperCase().slice(0, 2) })}
              maxLength={2}
              autoComplete="address-level1"
              disabled={disabled}
            />
          </FormField>
        </div>
      </fieldset>
    </div>
  );
}
