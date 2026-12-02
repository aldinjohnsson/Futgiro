import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Loader2, X } from 'lucide-react';
import FormField, { INPUT_CLASS } from '@/components/common/FormField';
import ModalShell from '@/components/common/ModalShell';
import PhotoPicker from '@/components/common/PhotoPicker';
import ProfileFields from '@/components/profile/ProfileFields';
import { useAuth } from '@/hooks/useAuth';
import { EMPTY_PROFILE_DETAILS, validateProfileDetails } from '@/lib/profileOptions';
import { AuthServiceError, signIn, signInWithGoogle, signUp } from '@/services/authService';
import type { ProfileDetails } from '@/types/futgiro';

type AuthMode = 'signin' | 'signup';

type AuthModalProps = {
  onClose: () => void;
  initialMode?: AuthMode;
};

type FormValues = {
  email: string;
  password: string;
  isPlayer: boolean;
  isCourtOwner: boolean;
};

const INITIAL_VALUES: FormValues = {
  email: '',
  password: '',
  isPlayer: true,
  isCourtOwner: false,
};

const GENERIC_ERROR = 'Algo deu errado. Tente novamente.';

const validate = (mode: AuthMode, values: FormValues, details: ProfileDetails, hasPhoto: boolean): string | null => {
  if (!values.email.includes('@')) return 'Informe um e-mail válido.';
  if (values.password.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (mode === 'signup') {
    if (!hasPhoto) return 'Adicione uma foto de perfil para criar a conta.';
    if (!values.isPlayer && !values.isCourtOwner) return 'Escolha pelo menos um perfil.';
    const detailsError = validateProfileDetails(details, values.isPlayer);
    if (detailsError) return detailsError;
  }
  return null;
};

export default function AuthModal({ onClose, initialMode = 'signin' }: AuthModalProps) {
  const { refreshProfile } = useAuth();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES);
  const [details, setDetails] = useState<ProfileDetails>(EMPTY_PROFILE_DETAILS);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<Blob | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const titleId = 'auth-modal-title';

  const updateField = (field: keyof FormValues) => (event: ChangeEvent<HTMLInputElement>) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
  };

  const toggleRole = (role: 'isPlayer' | 'isCourtOwner') => {
    setValues((current) => ({ ...current, [role]: !current[role] }));
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validate(mode, values, details, avatar !== null);
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSaving(true);
    setError(null);
    setNotice(null);
    try {
      const email = values.email.trim();
      if (mode === 'signin') {
        await signIn(email, values.password);
      } else {
        if (!avatar) return;
        const { signedIn } = await signUp({
          avatar,
          email,
          password: values.password,
          details,
          isPlayer: values.isPlayer,
          isCourtOwner: values.isCourtOwner,
        });
        if (!signedIn) {
          setMode('signin');
          setNotice('Conta criada! Enviamos um link de confirmação para o seu e-mail. Depois de confirmar, é só entrar.');
          setValues((current) => ({ ...current, password: '' }));
          setIsSaving(false);
          return;
        }
      }
      await refreshProfile();
      onClose();
    } catch (caught) {
      setError(caught instanceof AuthServiceError ? caught.message : GENERIC_ERROR);
      setIsSaving(false);
    }
  };

  const isSignup = mode === 'signup';

  const accessFields = (
    <>
      <FormField label="E-mail" htmlFor="auth-email">
        <input
          id="auth-email"
          type="email"
          className={INPUT_CLASS}
          value={values.email}
          onChange={updateField('email')}
          placeholder="voce@exemplo.com"
          autoComplete="email"
        />
      </FormField>

      <FormField
        label="Senha"
        htmlFor="auth-password"
        hint={isSignup ? 'Use pelo menos 8 caracteres, com letras e números.' : undefined}
      >
        <input
          id="auth-password"
          type="password"
          className={INPUT_CLASS}
          value={values.password}
          onChange={updateField('password')}
          autoComplete={isSignup ? 'new-password' : 'current-password'}
        />
      </FormField>
    </>
  );

  return (
    <ModalShell titleId={titleId} onClose={onClose} persistent>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div>
          <h2 id={titleId} className="text-xl font-extrabold text-navy-900">
            {isSignup ? 'Criar conta' : 'Entrar na sua conta'}
          </h2>
          <p className="mt-1 text-sm text-navy-500">
            {isSignup ? 'Jogue, organize partidas ou gerencie suas quadras.' : 'Use o e-mail e a senha do seu cadastro.'}
          </p>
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

      <div role="tablist" aria-label="Tipo de acesso" className="grid grid-cols-2 gap-2 p-5 pb-0 sm:px-6">
        {(['signin', 'signup'] as AuthMode[]).map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={mode === option}
            onClick={() => switchMode(option)}
            className={`rounded-xl px-4 py-2.5 text-sm font-bold transition-colors ${
              mode === option ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-700 hover:bg-navy-100'
            }`}
          >
            {option === 'signin' ? 'Entrar' : 'Criar conta'}
          </button>
        ))}
      </div>

      <div className="px-5 pt-5 sm:px-6">
        <button
          type="button"
          disabled={isSaving}
          onClick={() => {
            setIsSaving(true);
            setError(null);
            signInWithGoogle().catch((caught) => {
              setError(caught instanceof AuthServiceError ? caught.message : GENERIC_ERROR);
              setIsSaving(false);
            });
          }}
          className="flex w-full items-center justify-center gap-3 rounded-xl bg-white px-6 py-3 text-sm font-bold text-navy-900 ring-1 ring-navy-200 transition-colors hover:bg-navy-50 disabled:opacity-60"
        >
          <GoogleMark />
          {isSignup ? 'Criar conta com o Google' : 'Entrar com o Google'}
        </button>
        <p className="mt-2 text-center text-xs text-navy-500">
          {isSignup ? 'Pegamos seu nome e foto do Google. Você completa o resto depois.' : 'Ou entre com e-mail e senha:'}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5 overflow-y-auto p-5 sm:p-6" noValidate>
        {isSignup && (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-bold text-navy-800">Foto de perfil (obrigatória)</legend>
            <PhotoPicker onChange={setAvatar} disabled={isSaving} />
          </fieldset>
        )}

        {isSignup && (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-bold text-navy-800">Como você vai usar o app?</legend>
            <RoleOption
              label="Quero jogar"
              description="Entrar em partidas, pagar sua vaga e montar times."
              checked={values.isPlayer}
              onToggle={() => toggleRole('isPlayer')}
            />
            <RoleOption
              label="Sou dono de quadra"
              description="Cadastrar quadras, horários e gerenciar as partidas delas."
              checked={values.isCourtOwner}
              onToggle={() => toggleRole('isCourtOwner')}
            />
            <p className="text-xs text-navy-500">Você pode ter os dois perfis ao mesmo tempo.</p>
          </fieldset>
        )}

        {isSignup ? (
          <ProfileFields
            idPrefix="signup"
            values={details}
            onChange={(patch) => setDetails((current) => ({ ...current, ...patch }))}
            showPlayerFields={values.isPlayer}
            disabled={isSaving}
          >
            <fieldset className="flex flex-col gap-4">
              <legend className="mb-2 text-sm font-bold text-navy-800">Acesso</legend>
              {accessFields}
            </fieldset>
          </ProfileFields>
        ) : (
          accessFields
        )}

        {notice && (
          <p role="status" className="rounded-xl bg-pitch-50 px-4 py-3 text-sm font-semibold text-pitch-800 ring-1 ring-pitch-200">
            {notice}
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={isSaving}
          className="flex items-center justify-center gap-2 rounded-xl bg-pitch-500 px-6 py-3 text-sm font-bold text-navy-900 shadow-lg shadow-pitch-500/25 transition-all hover:bg-pitch-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {isSignup ? 'Criar minha conta' : 'Entrar'}
        </button>
      </form>
    </ModalShell>
  );
}

type RoleOptionProps = {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
};

function RoleOption({ label, description, checked, onToggle }: RoleOptionProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      className={`flex w-full items-start gap-3 rounded-2xl p-4 text-left ring-1 transition-all ${
        checked ? 'bg-pitch-50 ring-pitch-400' : 'bg-white ring-navy-100 hover:ring-navy-300'
      }`}
    >
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 ${
          checked ? 'border-pitch-600 bg-pitch-600' : 'border-navy-300 bg-white'
        }`}
      />
      <span>
        <span className="block text-sm font-bold text-navy-900">{label}</span>
        <span className="mt-0.5 block text-xs text-navy-500">{description}</span>
      </span>
    </button>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}
