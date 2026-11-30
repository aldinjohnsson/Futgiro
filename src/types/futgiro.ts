export type CourtSlot = {
  id: string;
  weekday: number;
  startTime: string;
};

export type Court = {
  id: string;
  ownerId: string | null;
  name: string;
  city: string;
  address: string;
  rating: number | null;
  reviewCount: number;
  photoUrl: string;
  priceTotal: number | null;
  slots: CourtSlot[];
};

export type MatchPlayer = {
  id: string;
  // Account of the player, when they joined with one (invited or accepted request).
  userId: string | null;
  name: string;
  isGoalkeeper: boolean;
  // Where the player plays in this match; null when it was not set.
  position: PlayerPosition | null;
  isExempt: boolean;
  teamNumber: number | null;
  isPaid: boolean;
};

export type Match = {
  id: string;
  ownerId: string | null;
  modality: string;
  startsAt: string;
  courtId: string;
  totalSpots: number;
  goalkeeperSpots: number;
  requiresPayment: boolean;
  priceTotal: number | null;
  organizer: string;
  paymentReleased: boolean;
  // Public: players can ask to join. Otherwise only people the organizer invites can join.
  isPublic: boolean;
  // pending: waiting for the court owner to approve the time. rejected: the court owner declined it.
  bookingStatus: BookingStatus;
  bookingReason: string | null;
  players: MatchPlayer[];
};

export type BookingStatus = 'pending' | 'confirmed' | 'rejected';

export type AppNotification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  matchId: string | null;
  createdAt: string;
};

export type DominantFoot = 'right' | 'left' | 'both';

export type PlayerPosition =
  | 'goalkeeper'
  | 'defender'
  | 'fullback'
  | 'defensive_midfielder'
  | 'midfielder'
  | 'forward';

// Editable personal data. Empty strings stand for "not filled in".
export type ProfileDetails = {
  fullName: string;
  displayName: string;
  birthDate: string;
  dominantFoot: DominantFoot | '';
  positions: PlayerPosition[];
  cep: string;
  street: string;
  addressNumber: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
};

export type AccountProfile = ProfileDetails & {
  id: string;
  isPlayer: boolean;
  isCourtOwner: boolean;
  avatarUrl: string | null;
  availableForGames: boolean;
  // ISO timestamps of the time window the player marked as available, when any.
  availableFrom: string | null;
  availableUntil: string | null;
};

// What other accounts see when searching for players.
export type AvailablePlayer = {
  id: string;
  name: string;
  avatarUrl: string | null;
  age: number | null;
  neighborhood: string;
  city: string;
  state: string;
  dominantFoot: DominantFoot | '';
  positions: PlayerPosition[];
  availableFrom: string;
  availableUntil: string;
  invitationPending: boolean;
  matchesPlayed: number;
};

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

// An invitation the signed-in account received.
export type MatchInvitation = {
  id: string;
  status: InvitationStatus;
  respondedAt: string | null;
  matchId: string;
  courtId: string;
  modality: string;
  startsAt: string;
  requiresPayment: boolean;
  inviterName: string;
  asGoalkeeper: boolean;
};

// An invitation the signed-in account sent, with the player's answer.
export type SentInvitation = {
  id: string;
  matchId: string;
  courtId: string;
  modality: string;
  startsAt: string;
  inviteeName: string;
  asGoalkeeper: boolean;
  status: InvitationStatus;
  createdAt: string;
  respondedAt: string | null;
  // False while the answer (accepted or declined) was not shown to the person who invited yet.
  seen: boolean;
};

export type JoinRequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

// A request to join a public match, as the organizer sees it (with the requester's safe card and stats).
export type JoinRequestForReview = {
  id: string;
  matchId: string;
  courtId: string;
  modality: string;
  startsAt: string;
  requesterId: string;
  requesterName: string;
  avatarUrl: string | null;
  age: number | null;
  neighborhood: string;
  city: string;
  state: string;
  dominantFoot: DominantFoot | '';
  positions: PlayerPosition[];
  matchesPlayed: number;
  asGoalkeeper: boolean;
  message: string;
  status: JoinRequestStatus;
  createdAt: string;
  respondedAt: string | null;
};

// A request the signed-in account made.
export type MyJoinRequest = {
  id: string;
  matchId: string;
  courtId: string;
  modality: string;
  startsAt: string;
  asGoalkeeper: boolean;
  status: JoinRequestStatus;
  createdAt: string;
  respondedAt: string | null;
  // False while the answer (accepted or declined) was not shown to the player yet.
  seen: boolean;
};

// What a person may do in a match's management window.
// owner: everything. courtOwner: see who paid and mark payment only. participant: see players and teams only.
export type ManageRole = 'owner' | 'courtOwner' | 'participant';