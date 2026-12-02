const getInitials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

type PersonAvatarProps = { name: string; avatarUrl: string | null; size?: 'md' | 'lg' };

export default function PersonAvatar({ name, avatarUrl, size = 'md' }: PersonAvatarProps) {
  const dimension = size === 'lg' ? 'h-20 w-20 text-2xl' : 'h-14 w-14 text-lg';
  return (
    <span className={`flex ${dimension} shrink-0 items-center justify-center overflow-hidden rounded-full bg-pitch-100 font-extrabold text-pitch-800`}>
      {avatarUrl ? <img src={avatarUrl} alt={`Foto de ${name}`} className="h-full w-full object-cover" /> : getInitials(name)}
    </span>
  );
}
