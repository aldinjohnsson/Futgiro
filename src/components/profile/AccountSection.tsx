import { useState, type ReactNode } from 'react';
import { LogOut, ShieldCheck, Trophy } from 'lucide-react';
import AuthModal from '@/components/auth/AuthModal';
import { useAuth } from '@/hooks/useAuth';
import {
  AuthServiceError,
  refreshAccountSession,
  resendConfirmationEmail,
  updateProfileRoles,
} from '@/services/authService';

export default function AccountSection() {
  const { session, profile, isLoading, signOut, refreshProfile } = useAuth();
  const [isSavingRole, setIsSavingRole] = useState(false);
  const [roleMessage, setRoleMessage] = useState<string | null>(null);
  const toggleRole = async (role: 'isPlayer' | 'isCourtOwner') => {
    if (!session || !profile) return;
    const next = {
      isPlayer: role === 'isPlayer' ? !profile.isPlayer : profile.isPlayer,
      isCourtOwner: role === 'isCourtOwner' ? !profile.isCourtOwner : profile.isCourtOwner,
    };
    if (!next.isPlayer && !next.isCourtOwner) {
      setRoleMessage('Mantenha pelo menos um perfil ativo.');
      return;
    }
    setIsSavingRole(true);
    setRoleMessage(null);
    try {
      await updateProfileRoles(session.user.id, next);
      await refreshProfile();
    } catch (caught) {
      setRoleMessage(caught instanceof AuthServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setIsSavingRole(false);
    }
  };
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [confirmationBusy, setConfirmationBusy] = useState(false);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);

  const runConfirmationAction = async (action: () => Promise<void>, successMessage: string) => {
    setConfirmationBusy(true);
    setConfirmationMessage(null);
    try {
      await action();
      setConfirmationMessage(successMessage);
    } catch (caught) {
      setConfirmationMessage(caught instanceof AuthServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setConfirmationBusy(false);
    }
  };

  const email = session?.user.email;
  const needsConfirmation = session !== null && !session.user.email_confirmed_at;

  const handleSignOut = async () => {
    setIsSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
    } catch {
      setSignOutError('Não foi possível sair da conta. Tente novamente.');
    } finally {
      setIsSigningOut(false);
    }
  };

  const isSignedIn = session !== null;
  const hasProfile = profile !== null;

  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card ring-1 ring-navy-100 sm:p-8">
      <div>
        <h2 className="text-lg font-extrabold text-navy-900">Conta</h2>
        <p className="mt-1 text-sm text-navy-500">
          {isSignedIn ? 'Você está conectado.' : 'Entre ou crie sua conta para jogar e gerenciar quadras.'}
        </p>
      </div>

      {isLoading && <p className="text-sm font-semibold text-navy-500">Carregando sua conta...</p>}

      {!isLoading && !isSignedIn && (
        <button
          type="button"
          onClick={() => setIsAuthOpen(true)}
          className="self-start rounded-xl bg-navy-900 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-navy-800"
        >
          Entrar ou criar conta
        </button>
      )}

      {!isLoading && isSignedIn && (
        <>
          {hasProfile ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-3 sm:flex-row">
                <RoleBadge
                  active={profile.isPlayer}
                  disabled={isSavingRole}
                  onToggle={() => void toggleRole('isPlayer')}
                  icon={<Trophy className="h-4 w-4" aria-hidden="true" />}
                  label="Jogador"
                />
                <RoleBadge
                  active={profile.isCourtOwner}
                  disabled={isSavingRole}
                  onToggle={() => void toggleRole('isCourtOwner')}
                  icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                  label="Dono de quadra"
                />
              </div>
              <p className="text-xs text-navy-500">Toque em um perfil para ativar ou desativar.</p>
              {roleMessage && (
                <p role="alert" className="text-xs font-semibold text-red-700">
                  {roleMessage}
                </p>
              )}
            </div>
          ) : (
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 ring-1 ring-amber-100">
              Não encontramos o seu perfil. Saia e crie a conta novamente.
            </p>
          )}

          {needsConfirmation && (
            <div className="flex flex-col gap-3 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-100">
              <p className="text-sm font-semibold text-amber-800">
                Confirme seu e-mail{email ? ` (${email})` : ''} para criar partidas e cadastrar quadras. Até lá, você pode
                ver partidas e quadras.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={confirmationBusy || !email}
                  onClick={() =>
                    email &&
                    void runConfirmationAction(() => resendConfirmationEmail(email), 'Link reenviado. Confira sua caixa de entrada.')
                  }
                  className="rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-amber-800 ring-1 ring-amber-200 transition-colors hover:bg-amber-100 disabled:opacity-60"
                >
                  Reenviar e-mail
                </button>
                <button
                  type="button"
                  disabled={confirmationBusy}
                  onClick={() => void runConfirmationAction(refreshAccountSession, 'Conta atualizada.')}
                  className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-amber-500 disabled:opacity-60"
                >
                  Já confirmei
                </button>
              </div>
              {confirmationMessage && (
                <p role="status" className="text-xs font-semibold text-amber-800">
                  {confirmationMessage}
                </p>
              )}
            </div>
          )}

          {signOutError && (
            <p role="alert" className="text-sm font-semibold text-red-700">
              {signOutError}
            </p>
          )}

          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={isSigningOut}
            className="flex items-center gap-2 self-start rounded-xl bg-navy-50 px-5 py-3 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sair da conta
          </button>
        </>
      )}

      {isAuthOpen && <AuthModal onClose={() => setIsAuthOpen(false)} />}
    </section>
  );
}

type RoleBadgeProps = {
  active: boolean;
  disabled: boolean;
  onToggle: () => void;
  icon: ReactNode;
  label: string;
};

function RoleBadge({ active, disabled, onToggle, icon, label }: RoleBadgeProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      disabled={disabled}
      onClick={onToggle}
      className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ring-1 transition-colors disabled:opacity-60 ${
        active ? 'bg-pitch-50 text-pitch-800 ring-pitch-300' : 'bg-navy-50 text-navy-400 ring-navy-100 hover:text-navy-700'
      }`}
    >
      {icon}
      {label}
      <span className="sr-only">{active ? ' ativo' : ' inativo'}</span>
    </button>
  );
}