import { useState, type FormEvent } from 'react';
import { Loader2, Pencil, X } from 'lucide-react';
import FormField, { INPUT_CLASS } from '@/components/common/FormField';
import ProfileFields from '@/components/profile/ProfileFields';
import { useAuth } from '@/hooks/useAuth';
import { FOOT_OPTIONS, POSITION_OPTIONS, validateProfileDetails } from '@/lib/profileOptions';
import { AuthServiceError, requestEmailChange, updateProfileDetails } from '@/services/authService';
import type { AccountProfile, ProfileDetails } from '@/types/futgiro';

type ProfileEditorProps = {
  profile: AccountProfile;
};

const toDetails = (profile: AccountProfile): ProfileDetails => ({
  fullName: profile.fullName,
  displayName: profile.displayName,
  birthDate: profile.birthDate,
  dominantFoot: profile.dominantFoot,
  positions: profile.positions,
  cep: profile.cep,
  street: profile.street,
  addressNumber: profile.addressNumber,
  complement: profile.complement,
  neighborhood: profile.neighborhood,
  city: profile.city,
  state: profile.state,
});

export default function ProfileEditor({ profile }: ProfileEditorProps) {
  const { session, refreshProfile } = useAuth();
  const currentEmail = session?.user.email ?? '';
  const [details, setDetails] = useState<ProfileDetails>(() => toDetails(profile));
  const [email, setEmail] = useState(currentEmail);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const emailChanged = email.trim().toLowerCase() !== currentEmail.toLowerCase();
  const detailsChanged = JSON.stringify(details) !== JSON.stringify(toDetails(profile));
  const isDirty = emailChanged || detailsChanged;

  const startEditing = () => {
    setDetails(toDetails(profile));
    setEmail(currentEmail);
    setError(null);
    setMessage(null);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setError(null);
    setIsEditing(false);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session) return;
    setError(null);
    setMessage(null);

    const validationError = validateProfileDetails(details, profile.isPlayer);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (emailChanged && !email.includes('@')) {
      setError('Informe um e-mail válido.');
      return;
    }

    setIsSaving(true);
    try {
      if (detailsChanged) {
        await updateProfileDetails(session.user.id, details);
        await refreshProfile();
      }
      if (emailChanged) {
        await requestEmailChange(email.trim());
        setEmail(currentEmail);
        setMessage('Dados salvos. Enviamos um link de confirmação para o novo e-mail; ele só muda depois que você confirmar.');
      } else {
        setMessage('Dados salvos.');
      }
      setIsEditing(false);
    } catch (caught) {
      setError(caught instanceof AuthServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="rounded-3xl bg-white p-6 shadow-card ring-1 ring-navy-100 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-navy-900">Meus dados</h2>
          <p className="mt-1 text-sm text-navy-500">
            Seu endereço e data de nascimento ficam só com você. Os outros jogadores veem apenas o nome de exibição.
          </p>
        </div>
        <button
          type="button"
          onClick={isEditing ? cancelEditing : startEditing}
          disabled={isSaving}
          aria-label={isEditing ? 'Cancelar edição' : 'Editar meus dados'}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-900 text-white transition-colors hover:bg-navy-700 disabled:opacity-60"
        >
          {isEditing ? <X className="h-4 w-4" aria-hidden="true" /> : <Pencil className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>

      {!isEditing && (
        <>
          {message && (
            <p role="status" className="mt-4 rounded-xl bg-pitch-50 px-4 py-3 text-sm font-semibold text-pitch-800 ring-1 ring-pitch-200">
              {message}
            </p>
          )}
          <ProfileSummary profile={profile} email={currentEmail} />
        </>
      )}

      {isEditing && (
      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-5" noValidate>
        <ProfileFields
          idPrefix="profile"
          values={details}
          onChange={(patch) => setDetails((current) => ({ ...current, ...patch }))}
          showPlayerFields={profile.isPlayer}
          disabled={isSaving}
        >
          <FormField
            label="E-mail"
            htmlFor="profile-email"
            hint="Se mudar, enviamos um link de confirmação para o novo endereço."
          >
            <input
              id="profile-email"
              type="email"
              className={INPUT_CLASS}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              disabled={isSaving}
            />
          </FormField>
        </ProfileFields>

        {message && (
          <p role="status" className="rounded-xl bg-pitch-50 px-4 py-3 text-sm font-semibold text-pitch-800 ring-1 ring-pitch-200">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="submit"
            disabled={isSaving || !isDirty}
            className="flex items-center justify-center gap-2 rounded-xl bg-pitch-500 px-6 py-3 text-sm font-bold text-navy-900 transition-colors hover:bg-pitch-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Salvar alterações
          </button>
          <button
            type="button"
            onClick={cancelEditing}
            disabled={isSaving}
            className="rounded-xl bg-navy-50 px-6 py-3 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100 disabled:opacity-60"
          >
            Cancelar
          </button>
        </div>
      </form>
      )}
    </section>
  );
}

const formatBirthDate = (iso: string) => {
  const [year, month, day] = iso.split('-');
  return year && month && day ? `${day}/${month}/${year}` : '';
};

const formatAddress = (profile: AccountProfile) => {
  const street = [profile.street, profile.addressNumber].filter(Boolean).join(', ');
  const line1 = [street, profile.complement].filter(Boolean).join(' - ');
  const cityState = [profile.city, profile.state].filter(Boolean).join('/');
  const line2 = [profile.neighborhood, cityState].filter(Boolean).join(', ');
  const cep = profile.cep.length === 8 ? `CEP ${profile.cep.slice(0, 5)}-${profile.cep.slice(5)}` : '';
  return [line1, line2, cep].filter(Boolean).join(' · ');
};

function ProfileSummary({ profile, email }: { profile: AccountProfile; email: string }) {
  const foot = FOOT_OPTIONS.find((option) => option.value === profile.dominantFoot)?.label ?? '';
  const positions = POSITION_OPTIONS.filter((option) => profile.positions.includes(option.value))
    .map((option) => option.label)
    .join(', ');

  const rows: { label: string; value: string }[] = [
    { label: 'Nome completo', value: profile.fullName },
    { label: 'Nome de exibição', value: profile.displayName },
    { label: 'Data de nascimento', value: formatBirthDate(profile.birthDate) },
    { label: 'E-mail', value: email },
    ...(profile.isPlayer
      ? [
          { label: 'Pé dominante', value: foot },
          { label: 'Posições', value: positions },
        ]
      : []),
    { label: 'Endereço', value: formatAddress(profile) },
  ];

  return (
    <dl className="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {rows.map((row) => (
        <div key={row.label} className={row.label === 'Endereço' ? 'sm:col-span-2' : undefined}>
          <dt className="text-xs font-bold uppercase tracking-wide text-navy-400">{row.label}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold text-navy-900">
            {row.value || <span className="font-normal text-navy-400">Não informado</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}