import { useCallback, useEffect, useState } from 'react';
import Toast from '@/components/common/Toast';
import type { ShortcutId } from '@/components/home/QuickActions';
import AppHeader from '@/components/layout/AppHeader';
import BottomNav from '@/components/layout/BottomNav';
import { NAV_ITEMS, OWNER_NAV_ITEMS, type SectionId } from '@/components/layout/navItems';
import SideNav from '@/components/layout/SideNav';
import CourtFormModal from '@/components/court/CourtFormModal';
import CourtSlotsModal from '@/components/court/CourtSlotsModal';
import AuthModal from '@/components/auth/AuthModal';
import CompleteProfileModal from '@/components/auth/CompleteProfileModal';
import CreateMatchModal from '@/components/match/CreateMatchModal';
import RecurringTermModal from '@/components/match/RecurringTermModal';
import MatchDetailModal from '@/components/match/MatchDetailModal';
import EvaluateMatchModal from '@/components/feedback/EvaluateMatchModal';
import PendingEvaluationBanner, { EVALUATE_EVENT } from '@/components/feedback/PendingEvaluationBanner';
import MatchManageModal from '@/components/match/MatchManageModal';
import AvailabilityDialog from '@/components/players/AvailabilityDialog';
import InvitationPopup from '@/components/players/InvitationPopup';
import JoinRequestPopup from '@/components/players/JoinRequestPopup';
import InvitationsManager from '@/components/players/InvitationsManager';
import NotificationsPopup from '@/components/players/NotificationsPopup';
import PlayersModal from '@/components/players/PlayersModal';
import { useAuth } from '@/hooks/useAuth';
import { useCourts } from '@/hooks/useCourts';
import { useAppMode, type AppMode } from '@/hooks/useAppMode';
import { useInvitations } from '@/hooks/useInvitations';
import { useCalendarRules } from '@/hooks/useCalendarRules';
import { useNotifications } from '@/hooks/useNotifications';
import { usePendingEvaluations } from '@/hooks/usePendingEvaluations';
import { useJoinRequests } from '@/hooks/useJoinRequests';
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh';
import { useMatches } from '@/hooks/useMatches';
import { findCourt, isMatchUpcoming } from '@/lib/format';
import { formatMatchWhen, POSITION_OPTIONS, publicName } from '@/lib/profileOptions';
import HomePage from '@/pages/HomePage';
import MyFixedPage from '@/pages/MyFixedPage';
import ChampionshipsPage from '@/pages/ChampionshipsPage';
import FriendsPage from '@/pages/FriendsPage';
import TeamsPage from '@/pages/TeamsPage';
import type { MatchTemplate } from '@/components/match/CreateMatchModal';
import PerformancePage from '@/pages/PerformancePage';
import MatchesPage from '@/pages/MatchesPage';
import ProfilePage from '@/pages/ProfilePage';
import SchedulePage from '@/pages/SchedulePage';
import StatsPage from '@/pages/StatsPage';
import { runScheduledTasks } from '@/services/calendarRulesService';
import { AuthServiceError, setAvailability } from '@/services/authService';
import type { Court, ManageRole, Match } from '@/types/futgiro';

type ToastState = {
  id: number;
  message: string;
};

type CourtDialog = { kind: 'create' } | { kind: 'edit'; courtId: string } | { kind: 'slots'; courtId: string };

type MatchDialog = { kind: 'create'; template?: MatchTemplate } | { kind: 'detail' | 'manage'; matchId: string };

const UNAVAILABLE_MESSAGE = 'Esta função estará disponível em breve.';
const NO_NOTIFICATIONS_MESSAGE = 'Você não tem notificações novas.';
const MATCH_REQUESTED_MESSAGE =
  'Pedido enviado à quadra! Enquanto ela não aprova, você já pode chamar jogadores.';
const MATCH_CREATED_MESSAGE = 'Partida criada com sucesso.';
const JOIN_REQUESTED_MESSAGE = 'Pedido enviado! Avisamos você quando o organizador responder.';
const MATCH_DELETED_MESSAGE = 'Partida apagada. O horário está livre de novo.';
const LOGIN_REQUIRED_MESSAGE = 'Entre na sua conta para continuar.';
const OWNER_MODE_REQUIRED_MESSAGE = 'Mude para o modo Dono de quadra para cadastrar quadras.';
const COURT_OWNER_REQUIRED_MESSAGE = 'Ative o perfil de dono de quadra na sua conta para cadastrar quadras.';
const PLAYER_ROLE_REQUIRED_MESSAGE = 'Ative o perfil de jogador na sua conta para ficar disponível.';
const PLAYER_PROFILE_INCOMPLETE_MESSAGE = 'Escolha seu pé dominante e suas posições em Meus dados para ficar disponível.';
const AVAILABLE_MESSAGE = 'Pronto! Você aparece em Buscar jogadores nesse horário.';
const UNAVAILABLE_NOW_MESSAGE = 'Seu perfil não aparece mais em Buscar jogadores.';
const SEARCH_EMAIL_REQUIRED_MESSAGE = 'Confirme seu e-mail para buscar jogadores.';
const EMAIL_CONFIRMATION_REQUIRED_MESSAGE = 'Confirme seu e-mail para criar partidas e cadastrar quadras.';

function App() {
  const [section, setSection] = useState<SectionId>('home');
  const [matchDialog, setMatchDialog] = useState<MatchDialog | null>(null);
  const [courtDialog, setCourtDialog] = useState<CourtDialog | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [setupLater, setSetupLater] = useState(false);
  const [isPlayersOpen, setIsPlayersOpen] = useState(false);
  // Match preselected in the player search (the one just created).
  // Fixed-time request started right after creating a match (the term must be signed).
  const [fixedRequest, setFixedRequest] = useState<{ matchId: string; summary: string } | null>(null);
  const [playersMatchId, setPlayersMatchId] = useState<string | undefined>(undefined);
  const [isAvailabilityBusy, setIsAvailabilityBusy] = useState(false);
  const [isAvailabilityOpen, setIsAvailabilityOpen] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [isInvitationsOpen, setIsInvitationsOpen] = useState(false);
  const [managerTab, setManagerTab] = useState<'received' | 'sent' | 'requests' | undefined>(undefined);
  const { session, profile, refreshProfile } = useAuth();
  const userId = session?.user.id ?? null;
  const { mode, setMode, hasBothRoles } = useAppMode(userId, profile);
  const isEmailConfirmed = Boolean(session?.user.email_confirmed_at);
  const { courts, isLoading: courtsLoading, error: courtsError, reload: reloadCourts } = useCourts();
  const {
    matches,
    isLoading: matchesLoading,
    error: matchesError,
    reload: reloadMatches,
    refresh: refreshMatches,
  } = useMatches();
  useRealtimeRefresh(refreshMatches);
  const { rules, holidays, reload: reloadRules } = useCalendarRules();
  const { pending: pendingEvaluations, reload: reloadPendingEvaluations } = usePendingEvaluations(userId, isEmailConfirmed);
  const [evaluating, setEvaluating] = useState<{ matchId: string; title: string } | null>(null);

  // Creates the coming weeks of fixed bookings and asks court owners about upcoming holidays.
  useEffect(() => {
    if (!userId || !isEmailConfirmed) return;
    const run = () =>
      void runScheduledTasks().then((created) => {
        if (created > 0) void refreshMatches();
      });
    run();
    const timer = window.setInterval(run, 60 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [userId, isEmailConfirmed, refreshMatches]);

  const showToast = useCallback((message: string) => setToast({ id: Date.now(), message }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  // Opens the evaluation of the match that closes first; used by the banner and by "Avaliar agora" buttons.
  const openEvaluation = useCallback(() => {
    const next = pendingEvaluations[0];
    if (!next) return;
    const court = courts.find((item) => item.id === next.courtId);
    setIsInvitationsOpen(false);
    setEvaluating({ matchId: next.matchId, title: `${court?.name ?? 'Quadra'} · ${formatMatchWhen(next.startsAt)}` });
  }, [pendingEvaluations, courts]);

  useEffect(() => {
    const handler = () => openEvaluation();
    window.addEventListener(EVALUATE_EVENT, handler);
    return () => window.removeEventListener(EVALUATE_EVENT, handler);
  }, [openEvaluation]);

  const {
    received: receivedInvitations,
    sent: sentInvitations,
    popup: invitationPopup,
    dismissPopup: dismissInvitationPopup,
    reload: reloadInvitations,
    markSeen: markResponsesSeen,
    pendingCount: pendingInvitationCount,
    unseenResponseCount,
  } = useInvitations({
    userId,
    enabled: isEmailConfirmed,
    suppressPopup: isInvitationsOpen,
    onResponses: (message) => {
      showToast(message);
      void refreshMatches();
    },
  });

  const {
    toReview: reviewRequests,
    mine: myJoinRequests,
    popup: joinRequestPopup,
    dismissPopup: dismissJoinRequestPopup,
    reload: reloadJoinRequests,
    markSeen: markJoinResponsesSeen,
    unseenAnswerCount,
  } = useJoinRequests({
    userId,
    enabled: isEmailConfirmed,
    suppressPopup: isInvitationsOpen,
    onResponses: (message) => {
      showToast(message);
      void refreshMatches();
    },
  });
  const { items: notifications, dismiss: dismissNotifications } = useNotifications(
    isEmailConfirmed ? userId : null,
    () => void refreshMatches(),
  );
  const closeMatchDialog = useCallback(() => setMatchDialog(null), []);
  const closeCourtDialog = useCallback(() => setCourtDialog(null), []);

  const navigate = (next: SectionId) => {
    setSection(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCreateMatch = () => {
    if (!session) {
      showToast(LOGIN_REQUIRED_MESSAGE);
      setIsAuthOpen(true);
      return;
    }
    if (!isEmailConfirmed) {
      showToast(EMAIL_CONFIRMATION_REQUIRED_MESSAGE);
      return;
    }
    if (!profile) {
      showToast('Carregando seu perfil. Tente de novo em instantes.');
      return;
    }
    setMatchDialog({ kind: 'create' });
  };

  const openCreateCourt = () => {
    if (!session) {
      showToast(LOGIN_REQUIRED_MESSAGE);
      setIsAuthOpen(true);
      return;
    }
    if (!isEmailConfirmed) {
      showToast(EMAIL_CONFIRMATION_REQUIRED_MESSAGE);
      return;
    }
    if (!profile?.isCourtOwner) {
      showToast(COURT_OWNER_REQUIRED_MESSAGE);
      return;
    }
    if (mode !== 'owner') {
      showToast(OWNER_MODE_REQUIRED_MESSAGE);
      return;
    }
    setCourtDialog({ kind: 'create' });
  };

  const openPlayers = () => {
    if (!session) {
      showToast(LOGIN_REQUIRED_MESSAGE);
      setIsAuthOpen(true);
      return;
    }
    if (!isEmailConfirmed) {
      showToast(SEARCH_EMAIL_REQUIRED_MESSAGE);
      return;
    }
    setPlayersMatchId(undefined);
    setIsPlayersOpen(true);
  };

  const openAvailability = () => {
    if (!session || !profile) {
      showToast(LOGIN_REQUIRED_MESSAGE);
      setIsAuthOpen(true);
      return;
    }
    if (!profile.isPlayer) {
      showToast(PLAYER_ROLE_REQUIRED_MESSAGE);
      return;
    }
    if (!profile.dominantFoot || profile.positions.length === 0) {
      showToast(PLAYER_PROFILE_INCOMPLETE_MESSAGE);
      navigate('profile');
      return;
    }
    setAvailabilityError(null);
    setIsAvailabilityOpen(true);
  };

  const saveAvailability = async (window: { from: Date; until: Date } | null) => {
    if (!session) return;
    setIsAvailabilityBusy(true);
    setAvailabilityError(null);
    try {
      await setAvailability(session.user.id, window);
      await refreshProfile();
      setIsAvailabilityOpen(false);
      showToast(window ? AVAILABLE_MESSAGE : UNAVAILABLE_NOW_MESSAGE);
    } catch (caught) {
      setAvailabilityError(
        caught instanceof AuthServiceError ? caught.message : 'Não foi possível atualizar sua disponibilidade.',
      );
    } finally {
      setIsAvailabilityBusy(false);
    }
  };

  const openInvitations = () => {
    if (!session) {
      showToast(LOGIN_REQUIRED_MESSAGE);
      setIsAuthOpen(true);
      return;
    }
    if (!isEmailConfirmed) {
      showToast(EMAIL_CONFIRMATION_REQUIRED_MESSAGE);
      return;
    }
    setIsInvitationsOpen(true);
  };

  // Court management only exists in court-owner mode; in player mode only the matches the account created.
  const canManageCourt = (court: Court) => userId !== null && mode === 'owner' && court.ownerId === userId;

  // Only the person who created a match owns it (the court owner acts as owner when it has no creator).
  const isMatchOwner = (match: Match, court: Court | undefined) =>
    userId !== null && (match.ownerId === userId || (match.ownerId === null && court?.ownerId === userId));

  // Matches the signed-in account was invited to, or already plays in.
  const involvedMatchIds = new Set(
    receivedInvitations.filter((item) => item.status === 'pending' || item.status === 'accepted').map((item) => item.matchId),
  );

  // owner: everything. courtOwner (court-owner mode): see payments and mark them. participant: see players and teams.
  const getManageRole = (match: Match, court: Court | undefined): ManageRole | null => {
    if (isMatchOwner(match, court)) return 'owner';
    if (userId !== null && mode === 'owner' && court?.ownerId === userId) return 'courtOwner';
    if (userId !== null && (match.players.some((player) => player.userId === userId) || involvedMatchIds.has(match.id))) {
      return 'participant';
    }
    return null;
  };

  const inviteMatchOptions = matches
    .filter((match) => isMatchUpcoming(match) && match.bookingStatus !== 'rejected' && isMatchOwner(match, findCourt(courts, match.courtId)))
    .map((match) => ({
      id: match.id,
      label: `${formatMatchWhen(match.startsAt)} · ${findCourt(courts, match.courtId)?.name ?? 'Quadra'} · ${match.modality}`,
    }));

  const isInvolved = (match: Match) => {
    if (userId === null) return false;
    const court = findCourt(courts, match.courtId);
    return (
      isMatchOwner(match, court) ||
      court?.ownerId === userId ||
      match.players.some((player) => player.userId === userId) ||
      involvedMatchIds.has(match.id)
    );
  };

  // Declined bookings disappear. Invite-only matches and matches waiting for the court are seen only by who is
  // involved with them; open (public, confirmed) matches are seen by everybody.
  const visibleMatches = matches.filter(
    (match) =>
      match.bookingStatus !== 'rejected' &&
      ((match.bookingStatus === 'confirmed' && match.isPublic) || isInvolved(match)),
  );
  // The public lists (home and "Partidas abertas") only carry open matches.
  const openMatches = visibleMatches.filter((match) => match.bookingStatus === 'confirmed' && match.isPublic);
  const myMatches = visibleMatches.filter(isInvolved);

  // Requests for matches this account owns.
  const visibleReviewRequests = reviewRequests.filter((request) => {
    const match = matches.find((item) => item.id === request.matchId);
    return match ? isMatchOwner(match, findCourt(courts, match.courtId)) : false;
  });
  const pendingReviewCount = visibleReviewRequests.filter((request) => request.status === 'pending').length;
  const visibleJoinPopup = joinRequestPopup
    ? joinRequestPopup.filter((request) => visibleReviewRequests.some((item) => item.id === request.id))
    : null;

  // The schedule manager belongs to court-owner mode.
  const navItems = mode === 'owner' ? OWNER_NAV_ITEMS : NAV_ITEMS;

  useEffect(() => {
    if (mode !== 'owner' && section === 'schedule') setSection('home');
    if (mode === 'owner' && section === 'fixed') setSection('home');
  }, [mode, section]);

  const changeMode = (next: AppMode) => {
    setMode(next);
    showToast(next === 'player' ? 'Modo Jogador ativado.' : 'Modo Dono de quadra ativado.');
  };

  const handleShortcut = (id: ShortcutId) => {
    if (id === 'create-match') {
      openCreateMatch();
      return;
    }
    if (id === 'find-players') {
      openPlayers();
      return;
    }
    if (id === 'find-courts') {
      document.getElementById('quadras')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    showToast(UNAVAILABLE_MESSAGE);
  };

  const handleCourtSaved = () => {
    setCourtDialog(null);
    void reloadCourts();
  };

  const openPlayersFor = (matchId: string) => {
    setPlayersMatchId(matchId);
    setIsPlayersOpen(true);
  };

  const handleMatchCreated = async (matchId: string, needsApproval: boolean, fixedSummary: string | null) => {
    setMatchDialog(null);
    showToast(needsApproval ? MATCH_REQUESTED_MESSAGE : MATCH_CREATED_MESSAGE);
    await reloadMatches();
    if (fixedSummary) {
      // Signs the terms first; inviting players follows.
      setFixedRequest({ matchId, summary: fixedSummary });
      return;
    }
    // Right after creating, the organizer can already start inviting players.
    openPlayersFor(matchId);
  };

  const handleMatchDeleted = () => {
    setMatchDialog(null);
    showToast(MATCH_DELETED_MESSAGE);
    void reloadMatches();
    void reloadInvitations();
  };

  const dialogMatch =
    matchDialog && matchDialog.kind !== 'create' ? matches.find((match) => match.id === matchDialog.matchId) : undefined;
  const dialogMatchCourt = dialogMatch ? findCourt(courts, dialogMatch.courtId) : undefined;
  const dialogManageRole = dialogMatch ? getManageRole(dialogMatch, dialogMatchCourt) : null;
  const dialogCourt: Court | undefined =
    courtDialog && courtDialog.kind !== 'create' ? findCourt(courts, courtDialog.courtId) : undefined;

  return (
    <div className="min-h-screen bg-navy-50">
      <SideNav items={navItems} active={section} onChange={navigate} onCreateMatch={openCreateMatch} />

      <div className="lg:pl-64">
        <AppHeader
          profile={profile}
          onNotificationsClick={openInvitations}
          onProfileClick={() => navigate('profile')}
          onOpenPlayers={openPlayers}
          onToggleAvailability={openAvailability}
          mode={mode}
          hasBothRoles={hasBothRoles}
          onModeChange={changeMode}
          hasInvitations={pendingInvitationCount + unseenResponseCount + pendingReviewCount + unseenAnswerCount + notifications.length > 0}
          isAvailabilityBusy={isAvailabilityBusy}
        />

        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:pb-16 lg:pt-10">
          {pendingEvaluations.length > 0 && <PendingEvaluationBanner count={pendingEvaluations.length} onEvaluate={openEvaluation} />}
          {section === 'home' && (
            <HomePage
              courts={courts}
              courtsLoading={courtsLoading}
              courtsError={courtsError}
              matches={openMatches}
              slotMatches={matches}
              rules={rules}
              matchesLoading={matchesLoading}
              matchesError={matchesError}
              onRetryMatches={() => void reloadMatches()}
              onOpenMatch={(match) => setMatchDialog({ kind: 'detail', matchId: match.id })}
              onSearchMatches={() => navigate('matches')}
              onShortcut={handleShortcut}
              onViewAllMatches={() => navigate('matches')}
              isSignedIn={Boolean(session)}
              onViewChampionships={() => navigate('championships')}
              onRetryCourts={() => void reloadCourts()}
              onCreateCourt={openCreateCourt}
              canManageCourt={canManageCourt}
              onEditCourt={(court) => setCourtDialog({ kind: 'edit', courtId: court.id })}
              onManageSlots={(court) => setCourtDialog({ kind: 'slots', courtId: court.id })}
            />
          )}
          {section === 'matches' && (
            <MatchesPage
              courts={courts}
              matches={openMatches}
              myMatches={myMatches}
              isLoading={matchesLoading}
              error={matchesError}
              onRetry={() => void reloadMatches()}
              onOpenMatch={(match) => setMatchDialog({ kind: 'detail', matchId: match.id })}
            />
          )}
          {section === 'schedule' && mode === 'owner' && (
            <SchedulePage
              userId={userId}
              courts={courts}
              matches={visibleMatches}
              isLoading={matchesLoading}
              error={matchesError}
              onRetry={() => void reloadMatches()}
              onManageMatch={(match) => setMatchDialog({ kind: 'manage', matchId: match.id })}
              onManageSlots={(court) => setCourtDialog({ kind: 'slots', courtId: court.id })}
              onCreateCourt={openCreateCourt}
              holidays={holidays}
              rules={rules}
              onRulesChanged={() => {
                void reloadCourts();
                void reloadMatches();
                void reloadRules();
              }}
              onBookingDecided={(approved) => {
                showToast(approved ? 'Horário aprovado. O organizador foi avisado.' : 'Horário recusado. O organizador foi avisado.');
                void reloadMatches();
              }}
            />
          )}
          {section === 'fixed' && (
            <MyFixedPage
              userId={userId}
              courts={courts}
              matches={myMatches}
              rules={rules}
              onManageMatch={(match) => setMatchDialog({ kind: 'manage', matchId: match.id })}
            />
          )}
          {section === 'friends' && (
            <FriendsPage
              isSignedIn={Boolean(session)}
              viewerId={userId}
              onCreateMatch={(template) => setMatchDialog({ kind: 'create', template })}
              onLoginRequired={() => {
                showToast(LOGIN_REQUIRED_MESSAGE);
                setIsAuthOpen(true);
              }}
            />
          )}
          {section === 'teams' && (
            <TeamsPage
              isSignedIn={Boolean(session)}
              viewerId={userId}
              onCreateMatch={(template) => setMatchDialog({ kind: 'create', template })}
              onLoginRequired={() => {
                showToast(LOGIN_REQUIRED_MESSAGE);
                setIsAuthOpen(true);
              }}
            />
          )}
          {section === 'championships' && (
            <ChampionshipsPage
              isSignedIn={Boolean(session)}
              viewerId={userId}
              onLoginRequired={() => {
                showToast(LOGIN_REQUIRED_MESSAGE);
                setIsAuthOpen(true);
              }}
            />
          )}
          {section === 'stats' && (
            <PerformancePage
              userId={userId}
              courts={courts}
              myMatches={myMatches}
              onLoginRequired={() => {
                showToast(LOGIN_REQUIRED_MESSAGE);
                setIsAuthOpen(true);
              }}
              onMatchesChanged={() => void reloadMatches()}
            >
              <StatsPage userId={userId} courts={courts} matches={visibleMatches} />
            </PerformancePage>
          )}
          {section === 'profile' && <ProfilePage profile={profile} />}
        </main>
      </div>

      <BottomNav items={navItems} active={section} onChange={navigate} />

      {matchDialog?.kind === 'create' && (
        <CreateMatchModal
          courts={courts}
          matches={matches}
          rules={rules}
          userId={userId ?? ''}
          organizerName={profile ? publicName(profile) : ''}
          organizer={{
            avatarUrl: profile?.avatarUrl ?? null,
            positions: (profile?.positions ?? []).map((value) => POSITION_OPTIONS.find((option) => option.value === value)?.label ?? value),
          }}
          template={matchDialog.template}
          onClose={closeMatchDialog}
          onSaved={(matchId, needsApproval, fixedSummary) => void handleMatchCreated(matchId, needsApproval, fixedSummary)}
        />
      )}

      {matchDialog?.kind === 'detail' && dialogMatch && dialogMatchCourt && (
        <MatchDetailModal
          match={dialogMatch}
          court={dialogMatchCourt}
          onClose={closeMatchDialog}
          manageRole={getManageRole(dialogMatch, dialogMatchCourt)}
          canJoin={mode === 'player'}
          viewerId={userId}
          isEmailConfirmed={isEmailConfirmed}
          myRequest={myJoinRequests.find((request) => request.matchId === dialogMatch.id)}
          onLoginRequired={() => {
            showToast(LOGIN_REQUIRED_MESSAGE);
            setIsAuthOpen(true);
          }}
          onRequested={() => {
            showToast(JOIN_REQUESTED_MESSAGE);
            void reloadJoinRequests();
          }}
          onManage={() => setMatchDialog({ kind: 'manage', matchId: dialogMatch.id })}
        />
      )}

      {matchDialog?.kind === 'manage' && dialogMatch && dialogMatchCourt && dialogManageRole && (
        <MatchManageModal
          match={dialogMatch}
          court={dialogMatchCourt}
          role={dialogManageRole}
          viewerId={userId}
          onRepeat={(past) => {
            // Same data and the same people (only those with an account can be invited again).
            setMatchDialog({
              kind: 'create',
              template: {
                courtId: past.courtId,
                modality: past.modality,
                totalSpots: past.totalSpots,
                isPublic: past.isPublic,
                inviteUserIds: past.players.map((player) => player.userId).filter((id): id is string => Boolean(id) && id !== userId),
              },
            });
          }}
          onClose={closeMatchDialog}
          onChanged={() => void reloadMatches()}
          onDeleted={handleMatchDeleted}
        />
      )}

      {courtDialog?.kind === 'create' && (
        <CourtFormModal court={null} onClose={closeCourtDialog} onSaved={handleCourtSaved} />
      )}

      {courtDialog?.kind === 'edit' && dialogCourt && (
        <CourtFormModal court={dialogCourt} onClose={closeCourtDialog} onSaved={handleCourtSaved} />
      )}

      {courtDialog?.kind === 'slots' && dialogCourt && (
        <CourtSlotsModal court={dialogCourt} onClose={closeCourtDialog} onChanged={() => void reloadCourts()} />
      )}

      {fixedRequest && (
        <RecurringTermModal
          matchId={fixedRequest.matchId}
          summary={fixedRequest.summary}
          onClose={() => {
            // Skipping the term keeps the match; it can be requested later in the match management.
            const { matchId } = fixedRequest;
            setFixedRequest(null);
            showToast('Sem problema: você pode pedir o horário fixo depois, em Gerenciar partida.');
            openPlayersFor(matchId);
          }}
          onRequested={() => {
            const { matchId } = fixedRequest;
            setFixedRequest(null);
            showToast('Pedido de horário fixo enviado! A quadra decide depois de aprovar a partida.');
            openPlayersFor(matchId);
          }}
        />
      )}

      {isPlayersOpen && (
        <PlayersModal onClose={() => setIsPlayersOpen(false)} matches={inviteMatchOptions} initialMatchId={playersMatchId} />
      )}

      {isAvailabilityOpen && profile && (
        <AvailabilityDialog
          profile={profile}
          isBusy={isAvailabilityBusy}
          error={availabilityError}
          onConfirm={(window) => void saveAvailability(window)}
          onStop={() => void saveAvailability(null)}
          onClose={() => setIsAvailabilityOpen(false)}
        />
      )}

      {isInvitationsOpen && (
        <InvitationsManager
          received={receivedInvitations}
          sent={sentInvitations}
          reviewRequests={visibleReviewRequests}
          myRequests={myJoinRequests}
          initialTab={managerTab}
          courts={courts}
          onClose={() => {
            setIsInvitationsOpen(false);
            setManagerTab(undefined);
          }}
          onChanged={() => {
            void reloadInvitations();
            void reloadMatches();
          }}
          onMarkSeen={() => void markResponsesSeen()}
          onRequestsChanged={() => void reloadJoinRequests()}
          onMarkRequestsSeen={() => void markJoinResponsesSeen()}
        />
      )}

      {invitationPopup && invitationPopup.length > 0 && !isInvitationsOpen && !evaluating && (
        <InvitationPopup
          invitations={invitationPopup}
          courts={courts}
          onAnswered={() => {
            void reloadInvitations();
            void reloadMatches();
          }}
          onLater={dismissInvitationPopup}
          onOpenManager={() => {
            dismissInvitationPopup();
            setIsInvitationsOpen(true);
          }}
        />
      )}

      {visibleJoinPopup && visibleJoinPopup.length > 0 && !isInvitationsOpen && !evaluating && !invitationPopup && (
        <JoinRequestPopup
          requests={visibleJoinPopup}
          courts={courts}
          onAnswered={() => {
            void reloadJoinRequests();
            void reloadMatches();
          }}
          onLater={dismissJoinRequestPopup}
          onOpenManager={() => {
            dismissJoinRequestPopup();
            setManagerTab('requests');
            setIsInvitationsOpen(true);
          }}
        />
      )}

      <NotificationsPopup items={notifications} onDismiss={(ids) => void dismissNotifications(ids)} />

      {evaluating && (
        <EvaluateMatchModal
          matchId={evaluating.matchId}
          title={evaluating.title}
          onClose={() => setEvaluating(null)}
          onDone={(earned) => {
            setEvaluating(null);
            showToast(earned > 0 ? `Avaliação enviada! +${earned} pontos de desconto.` : 'Avaliação enviada!');
            void reloadPendingEvaluations();
            void reloadMatches();
          }}
        />
      )}

      {profile && !profile.setupCompleted && !setupLater && (
        <CompleteProfileModal profile={profile} onLater={() => setSetupLater(true)} />
      )}

      {isAuthOpen && <AuthModal onClose={() => setIsAuthOpen(false)} />}

      {toast && <Toast key={toast.id} message={toast.message} onDismiss={dismissToast} />}
    </div>
  );
}

export default App;
