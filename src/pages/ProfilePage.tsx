import ProfileEditor from '@/components/profile/ProfileEditor';
import { FOOT_OPTIONS, POSITION_OPTIONS, publicName } from '@/lib/profileOptions';
import AccountSection from '@/components/profile/AccountSection';
import type { AccountProfile } from '@/types/futgiro';

type ProfilePageProps = {
  profile: AccountProfile | null;
};

const getInitials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

export default function ProfilePage({ profile }: ProfilePageProps) {
  const displayName = profile ? publicName(profile) : 'Visitante';
  const footLabel = FOOT_OPTIONS.find((option) => option.value === profile?.dominantFoot)?.label;
  const positionLabels = POSITION_OPTIONS.filter((option) => profile?.positions.includes(option.value)).map(
    (option) => option.label,
  );
  const playStyle = [footLabel, positionLabels.join(', ')].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col items-center gap-4 rounded-3xl bg-white p-6 text-center shadow-card ring-1 ring-navy-100 sm:flex-row sm:text-left sm:p-8">
        <span className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full bg-pitch-100 text-3xl font-extrabold text-pitch-800 ring-4 ring-pitch-50">
          {profile?.avatarUrl ? (
            <img src={profile.avatarUrl} alt={`Foto de ${displayName}`} className="h-full w-full object-cover" />
          ) : (
            getInitials(displayName)
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold text-navy-900">{displayName}</h1>
          <p className="mt-1 text-sm font-semibold text-navy-500">
            {profile ? 'Seu perfil de jogador e dono de quadra' : 'Entre para ver e editar seu perfil'}
          </p>
          {playStyle && <p className="mt-1 text-sm font-semibold text-pitch-800">{playStyle}</p>}
        </div>
      </section>

      {profile && <ProfileEditor profile={profile} />}

      <AccountSection />
    </div>
  );
}