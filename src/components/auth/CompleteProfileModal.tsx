import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import ProfileFields from '@/components/profile/ProfileFields';
import { useAuth } from '@/hooks/useAuth';
import { validateProfileDetails } from '@/lib/profileOptions';
import { AuthServiceError, completeProfileSetup } from '@/services/authService';
import type { AccountProfile, ProfileDetails } from '@/types/futgiro';

type CompleteProfileModalProps = {
  profile: AccountProfile;
  // Hides the step until the next visit.
  onLater: () => void;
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

// Second step of "Criar conta com o Google": the name and photo came from Google, the rest is asked here.
export default function CompleteProfileModal({ profile, onLater }: CompleteProfileModalProps) {
  const { refreshProfile } = useAuth();
  const [details, setDetails] = useState<ProfileDetails>(() => toDetails(profile));
  const [isPlayer, setIsPlayer] = useState(profile.isPlayer);
  const [isCourtOwner, setIsCourtOwner] = useState(profile.isCourtOwner);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isPlayer && !isCourtOwner) {
      setError('Escolha pelo menos um perfil.');
      return;
    }
    const validationError = validateProfileDetails(details, isPlayer);
    if (validationError) {
      setError(validationError);
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await completeProfileSetup(profile.id, details, { isPlayer, isCourtOwner });
      await refreshProfile();
    } catch (caught) {
      setError(caught instanceof AuthServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
      setIsSaving(false);
    }
  };

  return (
    <ModalShell titleId="complete-profile-title" onClose={onLater} persistent>
      <div className="border-b border-navy-100 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          {profile.avatarUrl && <img src={profile.avatarUrl} alt="" className="h-12 w-12 rounded-full object-cover" referrerPolicy="no-referrer" />}
          <div>
            <h2 id="complete-profile-title" className="text-xl font-extrabold text-navy-900">Complete seu perfil</h2>
            <p className="mt-1 text-sm text-navy-500">Pegamos seu nome e foto do Google. Falta pouco para você começar a pontuar.</p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5 overflow-y-auto p-5 sm:p-6" noValidate>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-bold text-navy-800">Como você vai usar o app?</legend>
          {[
            { label: 'Quero jogar', checked: isPlayer, toggle: () => setIsPlayer((value) => !value) },
            { label: 'Sou dono de quadra', checked: isCourtOwner, toggle: () => setIsCourtOwner((value) => !value) },
          ].map((option) => (
            <label key={option.label} className="flex items-center gap-3 rounded-xl p-3 text-sm font-bold text-navy-900 ring-1 ring-navy-100">
              <input type="checkbox" checked={option.checked} onChange={option.toggle} className="h-4 w-4 rounded border-navy-300" />
              {option.label}
            </label>
          ))}
        </fieldset>

        <ProfileFields
          idPrefix="complete"
          values={details}
          onChange={(patch) => setDetails((current) => ({ ...current, ...patch }))}
          showPlayerFields={isPlayer}
          disabled={isSaving}
        />

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        )}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={isSaving} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-pitch-500 px-6 py-3 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Salvar e continuar
          </button>
          <button type="button" onClick={onLater} disabled={isSaving} className="rounded-xl px-4 py-3 text-sm font-bold text-navy-600 hover:bg-navy-50">
            Agora não
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
