import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Loader2, Minus, Plus, Save, Wand2 } from 'lucide-react';
import {
  fetchTeamLineup,
  saveTeamLineup,
  TEAM_COLORS,
  TeamServiceError,
  type LineupPlayer,
  type LineupRole,
  type TeamColor,
} from '@/services/teamService';

type TeamLineupProps = { teamId: string; color: TeamColor; isCaptain: boolean; reloadKey: number };

const PRESETS = ['2-2-1', '1-2-2', '2-1-2', '3-2-1', '3-1-2', '4-4-2', '4-3-3'];
const MAX_FIELD = 10;
const MAX_LINES = 5;
const GK_SPOT = { x: 50, y: 90 };

const parseFormation = (value: string) =>
  value.split('-').map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 6).slice(0, MAX_LINES);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('');

// Slots from the defense (near the goalkeeper, bottom) to the attack (top).
function layoutSlots(lines: number[]) {
  const slots: { x: number; y: number }[] = [];
  lines.forEach((count, index) => {
    const y = lines.length === 1 ? 45 : 72 - index * (52 / (lines.length - 1));
    for (let j = 0; j < count; j += 1) slots.push({ x: ((j + 1) * 100) / (count + 1), y });
  });
  return slots;
}

// Puts the players on the formation slots, pulling substitutes in when there are empty slots.
function autoArrange(players: LineupPlayer[], lines: number[]): LineupPlayer[] {
  const slots = layoutSlots(lines).slice(0, MAX_FIELD);
  const field = players.filter((p) => p.role === 'field').sort((a, b) => (b.y ?? 0) - (a.y ?? 0) || (a.x ?? 0) - (b.x ?? 0));
  const bench = players.filter((p) => p.role === 'bench');
  const spots = new Map(
    [...field, ...bench].slice(0, slots.length).map((player, index) => [player.userId, slots[index]] as const),
  );
  return players.map((player) => {
    if (player.role === 'gk') return { ...player, ...GK_SPOT };
    const slot = spots.get(player.userId);
    return slot ? { ...player, role: 'field', x: slot.x, y: slot.y } : { ...player, role: 'bench', x: null, y: null };
  });
}

function StatsCard({ player }: { player: LineupPlayer }) {
  return (
    <div className="w-48 rounded-xl bg-navy-900 p-3 text-left text-xs text-white shadow-lift">
      <p className="truncate text-sm font-extrabold">{player.name}{player.isCaptain ? ' · Capitão' : ''}</p>
      {player.positions.length > 0 && <p className="truncate text-navy-300">{player.positions.join(', ')}</p>}
      <dl className="mt-2 grid grid-cols-3 gap-1 text-center">
        <div className="rounded-md bg-white/10 py-1"><dt className="text-[10px] text-navy-300">Gols</dt><dd className="text-sm font-extrabold">{player.goals}</dd></div>
        <div className="rounded-md bg-white/10 py-1"><dt className="text-[10px] text-navy-300">Assist.</dt><dd className="text-sm font-extrabold">{player.assists}</dd></div>
        <div className="rounded-md bg-white/10 py-1"><dt className="text-[10px] text-navy-300">Defesas</dt><dd className="text-sm font-extrabold">{player.saves}</dd></div>
      </dl>
      <p className="mt-2 flex justify-between font-semibold">
        <span>{player.rank ? `Ranking #${player.rank}` : 'Sem ranking'}</span>
        <span>{player.points} pts</span>
      </p>
      <p className="text-navy-300">{player.matchesPlayed} {player.matchesPlayed === 1 ? 'partida' : 'partidas'}</p>
    </div>
  );
}

export default function TeamLineup({ teamId, color, isCaptain, reloadKey }: TeamLineupProps) {
  const [players, setPlayers] = useState<LineupPlayer[] | null>(null);
  const [lines, setLines] = useState<number[]>([2, 2, 1]);
  const [dirty, setDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const pitchRef = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const shirt = TEAM_COLORS.find((item) => item.value === color)?.dot ?? 'bg-pitch-500';
  const shirtText = color === 'white' || color === 'yellow' ? 'text-navy-900' : 'text-white';

  const load = useCallback(async () => {
    try {
      const data = await fetchTeamLineup(teamId);
      if (dirtyRef.current) return; // never throw away what the captain is arranging
      setPlayers(data.players);
      setLines(parseFormation(data.formation).length > 0 ? parseFormation(data.formation) : [2, 2, 1]);
      setMessage(null);
    } catch (caught) {
      setMessage({ text: caught instanceof TeamServiceError ? caught.message : 'Não foi possível carregar a escalação.', isError: true });
    }
  }, [teamId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const change = (update: (current: LineupPlayer[]) => LineupPlayer[]) => {
    setPlayers((current) => (current ? update(current) : current));
    setDirty(true);
    setMessage(null);
  };

  const setRole = (id: string, role: LineupRole) =>
    change((current) => {
      const fieldCount = current.filter((p) => p.role === 'field').length;
      return current.map((player) => {
        if (role === 'gk' && player.role === 'gk' && player.userId !== id) return { ...player, role: 'bench', x: null, y: null };
        if (player.userId !== id) return player;
        if (role === 'gk') return { ...player, role, ...GK_SPOT };
        if (role === 'field') return { ...player, role, x: player.role === 'field' ? player.x : 20 + ((fieldCount * 23) % 60), y: player.role === 'field' ? player.y : 45 };
        return { ...player, role, x: null, y: null };
      });
    });

  const setLine = (index: number, delta: number) => {
    setLines((current) => current.map((count, i) => (i === index ? clamp(count + delta, 1, 6) : count)));
    setDirty(true);
  };
  const addLine = () => {
    setLines((current) => (current.length < MAX_LINES ? [...current, 1] : current));
    setDirty(true);
  };
  const removeLine = () => {
    setLines((current) => (current.length > 1 ? current.slice(0, -1) : current));
    setDirty(true);
  };
  const total = lines.reduce((sum, count) => sum + count, 0);

  const arrange = () => {
    if (total > MAX_FIELD) {
      setMessage({ text: `O esquema tem ${total} jogadores na linha; o máximo é ${MAX_FIELD}, fora o goleiro.`, isError: true });
      return;
    }
    change((current) => autoArrange(current, lines));
  };

  const save = async () => {
    if (!players) return;
    if (players.filter((p) => p.role === 'field').length > MAX_FIELD) {
      setMessage({ text: `No máximo ${MAX_FIELD} jogadores na linha, fora o goleiro.`, isError: true });
      return;
    }
    setIsSaving(true);
    try {
      await saveTeamLineup(teamId, lines.join('-'), players);
      dirtyRef.current = false;
      setDirty(false);
      setMessage({ text: 'Escalação salva.', isError: false });
      await load();
    } catch (caught) {
      setMessage({ text: caught instanceof TeamServiceError ? caught.message : 'Não foi possível salvar a escalação.', isError: true });
    } finally {
      setIsSaving(false);
    }
  };

  const startDrag = (event: ReactPointerEvent, id: string) => {
    if (!isCaptain) return;
    event.preventDefault();
    moved.current = false;
    setDragId(id);
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  };
  const drag = (event: ReactPointerEvent) => {
    if (!dragId || !pitchRef.current) return;
    const rect = pitchRef.current.getBoundingClientRect();
    const x = clamp(((event.clientX - rect.left) / rect.width) * 100, 6, 94);
    const y = clamp(((event.clientY - rect.top) / rect.height) * 100, 5, 95);
    moved.current = true;
    change((current) => current.map((p) => (p.userId === dragId ? { ...p, x, y } : p)));
  };
  const endDrag = () => setDragId(null);

  if (!players) {
    return message ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{message.text}</p> : <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />;
  }

  const placed = players.filter((p) => p.role !== 'bench' && p.x !== null && p.y !== null);
  const bench = players.filter((p) => p.role === 'bench');
  const activeId = dragId ? null : hoverId ?? selectedId;
  const active = players.find((p) => p.userId === activeId) ?? null;
  const nothingPlaced = placed.length === 0;

  return (
    <div className="flex flex-col gap-4">
      {message && <p role={message.isError ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-sm font-semibold ${message.isError ? 'bg-red-50 text-red-700' : 'bg-pitch-50 text-pitch-900'}`}>{message.text}</p>}

      {isCaptain && (
        <div className="rounded-2xl bg-navy-50 p-3">
          <p className="text-sm font-extrabold text-navy-800">Esquema (do goleiro até o ataque)</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => (
              <button key={preset} type="button" onClick={() => { setLines(parseFormation(preset)); setDirty(true); }}
                className={`rounded-full px-3 py-1 text-xs font-bold ${lines.join('-') === preset ? 'bg-navy-900 text-white' : 'bg-white text-navy-700 ring-1 ring-navy-200 hover:bg-navy-100'}`}>
                {preset}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {lines.map((count, index) => (
              <div key={index} className="flex items-center gap-1 rounded-lg bg-white px-1.5 py-1 ring-1 ring-navy-200">
                <button type="button" onClick={() => setLine(index, -1)} aria-label={`Menos um na linha ${index + 1}`} className="rounded p-1 text-navy-600 hover:bg-navy-50"><Minus className="h-3.5 w-3.5" aria-hidden="true" /></button>
                <span className="w-4 text-center text-sm font-extrabold tabular-nums text-navy-900" aria-label={`Linha ${index + 1}: ${count} jogadores`}>{count}</span>
                <button type="button" onClick={() => setLine(index, 1)} aria-label={`Mais um na linha ${index + 1}`} className="rounded p-1 text-navy-600 hover:bg-navy-50"><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>
              </div>
            ))}
            <button type="button" onClick={addLine} disabled={lines.length >= MAX_LINES} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-navy-700 ring-1 ring-navy-200 hover:bg-navy-100 disabled:opacity-40">+ linha</button>
            <button type="button" onClick={removeLine} disabled={lines.length <= 1} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-navy-700 ring-1 ring-navy-200 hover:bg-navy-100 disabled:opacity-40">− linha</button>
          </div>
          <p className="mt-2 text-xs text-navy-500">{lines.join('-')} = {total} na linha + goleiro. Depois de montar, arraste os jogadores no campo para ajustar.</p>
          <button type="button" onClick={arrange} className="mt-3 flex items-center gap-2 rounded-lg bg-navy-900 px-3 py-2 text-sm font-bold text-white hover:bg-navy-700">
            <Wand2 className="h-4 w-4" aria-hidden="true" />
            Organizar no campo
          </button>
        </div>
      )}

      <div
        ref={pitchRef}
        onPointerMove={drag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative mx-auto aspect-[3/4] w-full max-w-sm touch-none select-none overflow-hidden rounded-2xl bg-pitch-600 ring-1 ring-navy-200"
        style={{ backgroundImage: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0, rgba(255,255,255,0.06) 12.5%, transparent 12.5%, transparent 25%)' }}
        onClick={() => setSelectedId(null)}
      >
        <div className="pointer-events-none absolute inset-2 rounded-md border-2 border-white/60" />
        <div className="pointer-events-none absolute inset-x-2 top-1/2 h-0.5 -translate-y-1/2 bg-white/60" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/60" />
        <div className="pointer-events-none absolute left-1/2 top-2 h-[16%] w-[50%] -translate-x-1/2 border-2 border-t-0 border-white/60" />
        <div className="pointer-events-none absolute bottom-2 left-1/2 h-[16%] w-[50%] -translate-x-1/2 border-2 border-b-0 border-white/60" />
        <div className="pointer-events-none absolute left-1/2 top-2 h-[7%] w-[24%] -translate-x-1/2 border-2 border-t-0 border-white/60" />
        <div className="pointer-events-none absolute bottom-2 left-1/2 h-[7%] w-[24%] -translate-x-1/2 border-2 border-b-0 border-white/60" />

        {nothingPlaced && (
          <p className="absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-xl bg-navy-900/70 p-3 text-center text-sm font-semibold text-white">
            {isCaptain ? 'Ninguém em campo ainda. Escolha o goleiro e toque em "Organizar no campo".' : 'O capitão ainda não montou a escalação.'}
          </p>
        )}

        {placed.map((player) => {
          const x = player.x ?? 50;
          const y = player.y ?? 50;
          return (
            <button
              key={player.userId}
              type="button"
              onPointerDown={(event) => startDrag(event, player.userId)}
              onMouseEnter={() => setHoverId(player.userId)}
              onMouseLeave={() => setHoverId(null)}
              onFocus={() => setHoverId(player.userId)}
              onBlur={() => setHoverId(null)}
              onClick={(event) => {
                event.stopPropagation();
                if (!moved.current) setSelectedId((current) => (current === player.userId ? null : player.userId));
                moved.current = false;
              }}
              aria-label={`${player.name}${player.role === 'gk' ? ', goleiro' : ''}${player.isCaptain ? ', capitão' : ''}`}
              className={`absolute flex w-16 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 ${isCaptain ? 'cursor-grab active:cursor-grabbing' : ''} ${activeId === player.userId ? 'z-20' : 'z-10'}`}
              style={{ left: `${x}%`, top: `${y}%` }}
            >
              <span className={`relative flex h-11 w-11 items-center justify-center overflow-hidden rounded-full text-xs font-extrabold ring-2 ${player.role === 'gk' ? 'bg-yellow-300 text-navy-900 ring-navy-900' : `${shirt} ${shirtText} ring-white`}`}>
                {player.avatarUrl ? <img src={player.avatarUrl} alt="" className="h-full w-full object-cover" draggable={false} /> : initials(player.name)}
              </span>
              {player.isCaptain && (
                <span className="absolute right-1 top-0 flex h-4 w-4 items-center justify-center rounded-full bg-yellow-400 text-[10px] font-black text-navy-900 ring-1 ring-navy-900" aria-hidden="true">C</span>
              )}
              {player.role === 'gk' && <span className="absolute left-1 top-0 rounded bg-navy-900 px-1 text-[9px] font-black text-yellow-300" aria-hidden="true">GOL</span>}
              <span className="max-w-full truncate rounded bg-navy-900/70 px-1.5 text-[10px] font-bold leading-4 text-white">{player.name.split(' ')[0]}</span>
            </button>
          );
        })}

        {active && active.role !== 'bench' && active.x !== null && active.y !== null && (
          <div
            className="pointer-events-none absolute z-30"
            style={{ left: `${clamp(active.x, 28, 72)}%`, top: `${active.y}%`, transform: `translate(-50%, ${active.y < 50 ? '34px' : 'calc(-100% - 34px)'})` }}
          >
            <StatsCard player={active} />
          </div>
        )}
      </div>

      <section aria-label="Reservas">
        <h4 className="text-xs font-extrabold uppercase tracking-wide text-navy-500">Reservas ({bench.length})</h4>
        {bench.length === 0 ? (
          <p className="mt-1 text-sm text-navy-500">Todo o elenco está em campo.</p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-2">
            {bench.map((player) => (
              <li key={player.userId}>
                <button type="button" onClick={() => setSelectedId((current) => (current === player.userId ? null : player.userId))}
                  className={`flex items-center gap-2 rounded-full bg-white py-1 pl-1 pr-3 text-xs font-bold text-navy-800 ring-1 ${selectedId === player.userId ? 'ring-pitch-500' : 'ring-navy-200'} hover:bg-navy-50`}>
                  <span className={`flex h-7 w-7 items-center justify-center overflow-hidden rounded-full ${shirt} ${shirtText} text-[10px] font-extrabold`}>
                    {player.avatarUrl ? <img src={player.avatarUrl} alt="" className="h-full w-full object-cover" /> : initials(player.name)}
                  </span>
                  {player.name}{player.isCaptain ? ' (C)' : ''}
                </button>
              </li>
            ))}
          </ul>
        )}
        {active && active.role === 'bench' && <div className="mt-2"><StatsCard player={active} /></div>}
      </section>

      {isCaptain && (
        <section aria-label="Função de cada jogador">
          <h4 className="text-xs font-extrabold uppercase tracking-wide text-navy-500">Função de cada jogador</h4>
          <ul className="mt-2 flex flex-col gap-1.5">
            {players.map((player) => (
              <li key={player.userId} className="flex items-center justify-between gap-2 rounded-xl bg-white p-2 ring-1 ring-navy-100">
                <span className="min-w-0 truncate text-sm font-bold text-navy-900">{player.name}{player.isCaptain ? ' (C)' : ''}</span>
                <span role="radiogroup" aria-label={`Função de ${player.name}`} className="flex shrink-0 overflow-hidden rounded-lg ring-1 ring-navy-200">
                  {([['gk', 'Goleiro'], ['field', 'Em campo'], ['bench', 'Reserva']] as const).map(([role, label]) => (
                    <button key={role} type="button" role="radio" aria-checked={player.role === role} onClick={() => setRole(player.userId, role)}
                      className={`px-2.5 py-1.5 text-xs font-bold ${player.role === role ? 'bg-navy-900 text-white' : 'bg-white text-navy-700 hover:bg-navy-50'}`}>
                      {label}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => void save()} disabled={isSaving || !dirty}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-pitch-500 px-4 py-3 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-50">
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
            {dirty ? 'Salvar escalação' : 'Escalação salva'}
          </button>
        </section>
      )}
      {!isCaptain && <p className="text-xs text-navy-500">Passe o mouse (ou toque) em um jogador para ver gols, assistências, defesas e ranking.</p>}
    </div>
  );
}
