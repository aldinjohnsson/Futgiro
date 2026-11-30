import type { DominantFoot, PlayerPosition, ProfileDetails } from '@/types/futgiro';

export const FOOT_OPTIONS: { value: DominantFoot; label: string }[] = [
  { value: 'right', label: 'Destro' },
  { value: 'left', label: 'Canhoto' },
  { value: 'both', label: 'Ambidestro' },
];

export const POSITION_OPTIONS: { value: PlayerPosition; label: string }[] = [
  { value: 'goalkeeper', label: 'Goleiro' },
  { value: 'defender', label: 'Zagueiro' },
  { value: 'fullback', label: 'Lateral' },
  { value: 'defensive_midfielder', label: 'Volante' },
  { value: 'midfielder', label: 'Meia' },
  { value: 'forward', label: 'Atacante' },
];

export const EMPTY_PROFILE_DETAILS: ProfileDetails = {
  fullName: '',
  displayName: '',
  birthDate: '',
  dominantFoot: '',
  positions: [],
  cep: '',
  street: '',
  addressNumber: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
};

export const MIN_BIRTH_DATE = '1900-01-01';

export const onlyDigits = (value: string) => value.replace(/\D/g, '');

export const formatCep = (value: string) => {
  const digits = onlyDigits(value).slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
};

export const todayIso = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

export const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? '';

// Name shown to other people: the display name, or just the first name when none was chosen.
export const publicName = (profile: Pick<ProfileDetails, 'fullName' | 'displayName'>) =>
  profile.displayName.trim() || firstName(profile.fullName);

export function validateProfileDetails(details: ProfileDetails, requirePlayerFields: boolean): string | null {
  if (details.fullName.trim().length < 2) return 'Informe seu nome completo.';
  const displayLength = details.displayName.trim().length;
  if (displayLength < 2 || displayLength > 30) return 'O nome de exibição precisa ter de 2 a 30 caracteres.';
  if (!details.birthDate) return 'Informe sua data de nascimento.';
  if (details.birthDate < MIN_BIRTH_DATE || details.birthDate > todayIso()) return 'Informe uma data de nascimento válida.';
  if (requirePlayerFields) {
    if (!details.dominantFoot) return 'Escolha seu pé dominante.';
    if (details.positions.length === 0) return 'Escolha pelo menos uma posição.';
  }
  if (details.cep && onlyDigits(details.cep).length !== 8) return 'O CEP precisa ter 8 números.';
  if (details.state && !/^[A-Za-z]{2}$/.test(details.state.trim())) return 'Use a sigla do estado, com 2 letras.';
  return null;
}

export type CepAddress = {
  street: string;
  neighborhood: string;
  city: string;
  state: string;
};

export class CepLookupError extends Error {}

type ViaCepResponse = {
  erro?: boolean | string;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
};

// Looks up an address on ViaCEP (public service, allows browser requests).
export async function lookupCep(cep: string, signal?: AbortSignal): Promise<CepAddress> {
  const digits = onlyDigits(cep);
  if (digits.length !== 8) throw new CepLookupError('O CEP precisa ter 8 números.');
  let response: Response;
  try {
    response = await fetch(`https://viacep.com.br/ws/${digits}/json/`, { signal });
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === 'AbortError') throw caught;
    throw new CepLookupError('Não foi possível buscar o CEP. Preencha o endereço manualmente.');
  }
  if (!response.ok) throw new CepLookupError('Não foi possível buscar o CEP. Preencha o endereço manualmente.');
  const data = (await response.json()) as ViaCepResponse;
  if (data.erro) throw new CepLookupError('CEP não encontrado. Confira os números ou preencha o endereço.');
  return {
    street: data.logradouro ?? '',
    neighborhood: data.bairro ?? '',
    city: data.localidade ?? '',
    state: (data.uf ?? '').toUpperCase(),
  };
}

// ---- Availability windows ----

const timeOf = (date: Date) => date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const dayLabel = (date: Date, now = new Date()) => {
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay(date, now)) return 'hoje';
  if (sameDay(date, tomorrow)) return 'amanhã';
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
};

// True while the player's time window has not ended yet.
export const isAvailabilityActive = (
  profile: { availableForGames: boolean; availableUntil: string | null },
  now = Date.now(),
) => profile.availableForGames && profile.availableUntil !== null && Date.parse(profile.availableUntil) > now;

// "hoje, das 17:00 às 02:00 (dia seguinte)"
export function formatAvailabilityWindow(fromIso: string, untilIso: string): string {
  const from = new Date(fromIso);
  const until = new Date(untilIso);
  const nextDay = !sameDay(from, until);
  return `${dayLabel(from)}, das ${timeOf(from)} às ${timeOf(until)}${nextDay ? ' (dia seguinte)' : ''}`;
}

// Builds the window from a day and two clock times; ending earlier than the start means the next day.
export function buildAvailabilityWindow(
  day: string,
  fromTime: string,
  untilTime: string,
): { from: Date; until: Date } | null {
  const from = new Date(`${day}T${fromTime}`);
  const until = new Date(`${day}T${untilTime}`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(until.getTime())) return null;
  if (until <= from) until.setDate(until.getDate() + 1);
  return { from, until };
}

export const formatMatchWhen = (iso: string) => {
  const date = new Date(iso);
  return `${dayLabel(date)} ${timeOf(date)}`;
};