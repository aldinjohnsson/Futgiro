type EvaluationChipsProps = {
  goals: number;
  assists: number;
  saves: number;
  goodDefense: boolean;
  badGame: boolean;
  flatBall: boolean;
};

// Compact summary of what an evaluation says about a player.
export default function EvaluationChips({ goals, assists, saves, goodDefense, badGame, flatBall }: EvaluationChipsProps) {
  const chips: { text: string; tone: string }[] = [];
  if (goals > 0) chips.push({ text: `${goals} ${goals === 1 ? 'gol' : 'gols'}`, tone: 'bg-pitch-100 text-pitch-900' });
  if (assists > 0) chips.push({ text: `${assists} assist.`, tone: 'bg-sky-100 text-sky-900' });
  if (saves > 0) chips.push({ text: `${saves} ${saves === 1 ? 'defesa' : 'defesas'}`, tone: 'bg-indigo-100 text-indigo-900' });
  if (goodDefense) chips.push({ text: 'Bom jogo', tone: 'bg-pitch-50 text-pitch-800' });
  if (badGame) chips.push({ text: 'Mal no jogo', tone: 'bg-amber-100 text-amber-900' });
  if (flatBall) chips.push({ text: 'Bola murcha', tone: 'bg-red-100 text-red-800' });
  if (chips.length === 0) return <span className="text-xs text-navy-500">Sem destaques</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {chips.map((chip) => (
        <span key={chip.text} className={`rounded-full px-2 py-0.5 text-xs font-bold ${chip.tone}`}>
          {chip.text}
        </span>
      ))}
    </span>
  );
}
