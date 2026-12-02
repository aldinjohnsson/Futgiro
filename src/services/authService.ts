import { supabase } from '@/lib/supabase';
import type { AccountProfile, DominantFoot, PlayerPosition, ProfileDetails } from '@/types/futgiro';
import type { AuthError } from '@supabase/supabase-js';

export class AuthServiceError extends Error {}

type ProfileRow = {
  id: string;
  full_name: string;
  is_player: boolean;
  is_court_owner: boolean;
  avatar_url: string | null;
  display_name: string | null;
  birth_date: string | null;
  dominant_foot: DominantFoot | null;
  positions: PlayerPosition[] | null;
  cep: string | null;
  street: string | null;
  address_number: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  available_for_games: boolean | null;
  available_from: string | null;
  available_until: string | null;
  setup_completed: boolean | null;
};

export type SignUpInput = {
  email: string;
  password: string;
  details: ProfileDetails;
  isPlayer: boolean;
  isCourtOwner: boolean;
  avatar: Blob;
};

const AVATAR_BUCKET = 'avatars';
const PENDING_AVATAR_PREFIX = 'futgiro.pendingAvatar.';

export type ProfileRoles = {
  isPlayer: boolean;
  isCourtOwner: boolean;
};

const PROFILE_COLUMNS =
  'id, full_name, is_player, is_court_owner, avatar_url, display_name, birth_date, dominant_foot, positions, cep, street, address_number, complement, neighborhood, city, state, available_for_games, available_from, available_until, setup_completed';

const mapProfile = (row: ProfileRow): AccountProfile => ({
  id: row.id,
  fullName: row.full_name,
  displayName: row.display_name ?? '',
  birthDate: row.birth_date ?? '',
  dominantFoot: row.dominant_foot ?? '',
  positions: row.positions ?? [],
  cep: row.cep ?? '',
  street: row.street ?? '',
  addressNumber: row.address_number ?? '',
  complement: row.complement ?? '',
  neighborhood: row.neighborhood ?? '',
  city: row.city ?? '',
  state: row.state ?? '',
  isPlayer: row.is_player,
  isCourtOwner: row.is_court_owner,
  avatarUrl: row.avatar_url,
  availableForGames: row.available_for_games ?? false,
  availableFrom: row.available_from,
  availableUntil: row.available_until,
  setupCompleted: row.setup_completed ?? true,
});

const emptyToNull = (value: string) => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

// Column values for the profile table; empty fields are stored as null.
const detailsToColumns = (details: ProfileDetails) => ({
  full_name: details.fullName.trim(),
  display_name: emptyToNull(details.displayName),
  birth_date: emptyToNull(details.birthDate),
  dominant_foot: details.dominantFoot === '' ? null : details.dominantFoot,
  positions: details.positions,
  cep: emptyToNull(details.cep.replace(/\D/g, '')),
  street: emptyToNull(details.street),
  address_number: emptyToNull(details.addressNumber),
  complement: emptyToNull(details.complement),
  neighborhood: emptyToNull(details.neighborhood),
  city: emptyToNull(details.city),
  state: emptyToNull(details.state)?.toUpperCase() ?? null,
});

const translateAuthError = (error: AuthError) => {
  if (error.code === 'weak_password') return 'Esta senha é muito comum ou insegura. Escolha outra, misturando letras e números.';
  if (error.code === 'email_not_confirmed' || error.message.includes('Email not confirmed')) {
    return 'Confirme seu e-mail para entrar. Enviamos um link para a sua caixa de entrada.';
  }
  if (error.code === 'over_email_send_rate_limit' || error.message.includes('rate limit')) {
    return 'Muitas tentativas. Aguarde um pouco e tente novamente.';
  }
  if (error.message.includes('Invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (error.message.includes('already registered')) return 'Já existe uma conta com este e-mail.';
  if (error.message.includes('Password should be at least')) return 'A senha precisa ter pelo menos 8 caracteres.';
  return 'Não foi possível concluir. Tente novamente.';
};

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new AuthServiceError(translateAuthError(error));
}

// Opens Google's account chooser; the browser comes back to the app signed in. The profile is created from
// the Google data and the person completes the rest afterwards.
export async function signInWithGoogle(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
  if (error) throw new AuthServiceError('Não foi possível entrar com o Google. Tente novamente.');
}

// Marks the account as set up, ending the "complete your profile" step.
export async function completeProfileSetup(userId: string, details: ProfileDetails, roles: ProfileRoles): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ ...detailsToColumns(details), is_player: roles.isPlayer, is_court_owner: roles.isCourtOwner, setup_completed: true })
    .eq('id', userId);
  if (error) throw new AuthServiceError('Não foi possível salvar seus dados. Tente novamente.');
}

export type SignUpResult = {
  signedIn: boolean;
};

// The profile is created by a database trigger from the metadata below, so it exists even when
// the account has no session yet (e-mail confirmation pending).
export async function signUp(input: SignUpInput): Promise<SignUpResult> {
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: {
        ...detailsToColumns(input.details),
        is_player: input.isPlayer,
        is_court_owner: input.isCourtOwner,
      },
    },
  });
  if (error) throw new AuthServiceError(translateAuthError(error));
  if (!data.user) throw new AuthServiceError('Não foi possível criar a conta. Tente novamente.');
  // An existing e-mail comes back with no identities instead of an error.
  if (data.user.identities?.length === 0) throw new AuthServiceError('Já existe uma conta com este e-mail.');
  const userId = data.user.id;

  let signedIn = data.session !== null;
  if (!signedIn) {
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });
    signedIn = !signInError;
  }

  // Uploading needs a session. Without one (e-mail not confirmed yet) the photo waits on this device
  // and is sent the first time the account signs in.
  if (signedIn) {
    try {
      await uploadAvatar(userId, input.avatar);
    } catch {
      await savePendingAvatar(userId, input.avatar);
    }
  } else {
    await savePendingAvatar(userId, input.avatar);
  }
  return { signedIn };
}

export async function uploadAvatar(userId: string, photo: Blob): Promise<string> {
  const path = `${userId}/avatar.jpg`;
  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, photo, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
  if (uploadError) throw new AuthServiceError('Não foi possível enviar a foto. Tente novamente.');

  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  const avatarUrl = `${data.publicUrl}?v=${Date.now()}`;
  const { error: updateError } = await supabase.from('profiles').update({ avatar_url: avatarUrl }).eq('id', userId);
  if (updateError) throw new AuthServiceError('Não foi possível salvar a foto no seu perfil.');
  return avatarUrl;
}

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

async function savePendingAvatar(userId: string, photo: Blob): Promise<void> {
  try {
    localStorage.setItem(`${PENDING_AVATAR_PREFIX}${userId}`, await blobToDataUrl(photo));
  } catch {
    // Storage can be unavailable; the account can add the photo later from the profile page.
  }
}

// Sends a photo that was chosen at sign-up before the account could upload. Returns its address or null.
export async function uploadPendingAvatar(userId: string): Promise<string | null> {
  const key = `${PENDING_AVATAR_PREFIX}${userId}`;
  try {
    const dataUrl = localStorage.getItem(key);
    if (!dataUrl) return null;
    const photo = await (await fetch(dataUrl)).blob();
    const avatarUrl = await uploadAvatar(userId, photo);
    localStorage.removeItem(key);
    return avatarUrl;
  } catch {
    return null;
  }
}

// Fetches a fresh session so a just-confirmed e-mail shows up without signing out and in again.
export async function refreshAccountSession(): Promise<void> {
  const { error } = await supabase.auth.refreshSession();
  if (error) throw new AuthServiceError('Não foi possível atualizar a sua conta. Tente novamente.');
}

export async function resendConfirmationEmail(email: string): Promise<void> {
  const { error } = await supabase.auth.resend({ type: 'signup', email });
  if (error) throw new AuthServiceError(translateAuthError(error));
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (!error) return;
  // The server refuses to sign out a session it no longer knows (403). The device must still be able to leave,
  // so the saved session is removed here and the page reloads signed out.
  const { error: localError } = await supabase.auth.signOut({ scope: 'local' });
  if (!localError) return;
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith('sb-') && key.endsWith('-auth-token'))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    throw new AuthServiceError('Não foi possível sair da conta. Tente novamente.');
  }
  window.location.reload();
}

export async function fetchProfile(userId: string): Promise<AccountProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new AuthServiceError('Não foi possível carregar seu perfil.');
  return data ? mapProfile(data as ProfileRow) : null;
}

export async function updateProfileRoles(userId: string, roles: ProfileRoles): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ is_player: roles.isPlayer, is_court_owner: roles.isCourtOwner })
    .eq('id', userId);
  if (error) throw new AuthServiceError('Não foi possível salvar seus perfis.');
}

export async function updateProfileDetails(userId: string, details: ProfileDetails): Promise<void> {
  const { error } = await supabase.from('profiles').update(detailsToColumns(details)).eq('id', userId);
  if (error) throw new AuthServiceError('Não foi possível salvar seus dados. Tente novamente.');
}

// The address only changes after the person confirms it from the link sent by e-mail.
export async function requestEmailChange(newEmail: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ email: newEmail });
  if (error) {
    if (error.message.includes('already')) throw new AuthServiceError('Já existe uma conta com este e-mail.');
    throw new AuthServiceError(translateAuthError(error));
  }
}

export type AvailabilityWindow = { from: Date; until: Date };

// Marks the account as available during the window, or as not available when null.
export async function setAvailability(userId: string, window: AvailabilityWindow | null): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update(
      window
        ? { available_for_games: true, available_from: window.from.toISOString(), available_until: window.until.toISOString() }
        : { available_for_games: false, available_from: null, available_until: null },
    )
    .eq('id', userId);
  if (error) {
    throw new AuthServiceError(
      error.message.includes('profiles_availability_window_valid')
        ? 'O horário precisa ter no máximo 48 horas e terminar depois de começar.'
        : 'Não foi possível atualizar sua disponibilidade. Tente novamente.',
    );
  }
}