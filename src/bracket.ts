export const formats = [2, 4, 8, 16, 32] as const;
export type Format = 'auto' | `${typeof formats[number]}`;

type QualificationResult = { name: string; score: number };
export type Pilot = QualificationResult & { seed: number };
export type MatchPick = { lineup: [number, number]; winner: number };
export type Picks = Partial<Record<string, MatchPick>>;

export type BracketMatch = {
  id: string;
  number: number;
  participants: [Pilot | undefined, Pilot | undefined];
  sources: BracketMatch[];
  winner: Pilot | undefined;
};

export type Direction = 'left' | 'right';
type BracketColumn = { matches: BracketMatch[]; round: number; direction: Direction | null };

export function isFormat(value: unknown): value is Format {
  return value === 'auto' || formats.some((size) => String(size) === value);
}

export const example = [
  'Sideways 97.5',
  'Night Shift 89',
  'Zero Angle 94',
  'Kitsune 86',
  'Vortex 95.5',
  'Afterburn 82',
  'Lowline 91',
  'Apex 88',
].join('\n');

export function parseQualification(text: string): QualificationResult[] {
  const best = new Map<string, QualificationResult & { index: number }>();

  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line) continue;

    const match = line.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)$/);
    if (!match) throw new Error(`Строка ${index + 1}. Укажите ник и балл, например «Sideways 97.5».`);

    const [, name, rawScore] = match;
    const score = Number(rawScore.replace(',', '.'));
    if (!Number.isFinite(score) || score > 100) {
      throw new Error(`Строка ${index + 1}. Балл должен быть от 0 до 100.`);
    }

    const earlier = best.get(name);
    if (!earlier || score >= earlier.score) best.set(name, { name, score, index });
  }

  return [...best.values()].sort((a, b) => b.score - a.score || b.index - a.index);
}

export function seedBracket(ranking: readonly QualificationResult[], format: Format): Pilot[] {
  const size = format === 'auto'
    ? formats.findLast((supported) => supported <= ranking.length)
    : Number(format);

  if (!size) throw new Error('Для сетки нужны минимум два пилота.');
  if (ranking.length < size) {
    throw new Error(`Для топ-${size} нужно ещё пилотов: ${size - ranking.length}.`);
  }

  return ranking.slice(0, size).map(({ name, score }, index) => ({ name, score, seed: index + 1 }));
}

export function roundName(size: number, round = 0) {
  if (size === 2) return 'Финал';
  if (round === 0 || size >= 16) return `Топ-${size}`;
  if (size === 8) return 'Четвертьфинал';
  return 'Полуфинал';
}

export function loserOf(match: BracketMatch): Pilot | undefined {
  return match.winner && match.participants.find((pilot) => pilot !== match.winner);
}

export function buildBracket(pilots: readonly Pilot[], picks: Picks) {
  const size = pilots.length;
  // RDS folds each half into the next round in this seed order.
  let leadingSeeds = [1];
  while (leadingSeeds.length < size / 2) {
    const sum = 2 * leadingSeeds.length + 1;
    leadingSeeds = leadingSeeds.flatMap((seed) => [seed, sum - seed]);
  }

  let sequence = 0;
  function makeMatch(
    id: string,
    participants: BracketMatch['participants'],
    sources: BracketMatch[] = [],
  ): BracketMatch {
    const pick = picks[id];
    const winner = pick && pick.lineup.every((seed, index) => seed === participants[index]?.seed)
      ? participants.find((pilot) => pilot?.seed === pick.winner)
      : undefined;

    return {
      id,
      number: ++sequence,
      participants,
      sources,
      winner,
    };
  }

  let currentRound = leadingSeeds.map((seed, index) =>
    makeMatch(`0-${index}`, [pilots[seed - 1], pilots[size - seed]]),
  );
  const rounds = [currentRound];

  while (currentRound.length > 1) {
    const next: BracketMatch[] = [];
    for (let index = 0; index < currentRound.length; index += 2) {
      const first = currentRound[index];
      const second = currentRound[index + 1];
      next.push(makeMatch(`${rounds.length}-${index / 2}`, [first.winner, second.winner], [first, second]));
    }
    currentRound = next;
    rounds.push(next);
  }

  const semifinals = rounds.at(-2);
  const bronze = semifinals && makeMatch(
    'bronze',
    [loserOf(semifinals[0]), loserOf(semifinals[1])],
    semifinals,
  );

  return { rounds, bronze, final: currentRound[0] };
}

export function pairsToText(matches: readonly BracketMatch[]): string {
  return matches
    .flatMap(({ participants: [first, second] }) => first && second
      ? [`${first.name} ${first.score}\n${second.name} ${second.score}`]
      : [])
    .join('\n\n');
}

export function bracketColumns(rounds: readonly BracketMatch[][], mirrored: boolean): BracketColumn[] {
  const stages: BracketColumn[] = rounds.slice(0, -1).map((matches, round) => ({ matches, round, direction: 'right' }));
  const finalRound = rounds.length - 1;
  const final: BracketColumn = { matches: rounds[finalRound], round: finalRound, direction: null };
  if (!mirrored) return [...stages, final];

  const left = stages.map(({ matches, ...stage }) => ({
    ...stage,
    matches: matches.slice(0, matches.length / 2),
  }));
  const right = stages.map<BracketColumn>(({ matches, round }) => ({
    round,
    direction: 'left',
    matches: matches.slice(matches.length / 2),
  })).reverse();
  return [...left, final, ...right];
}
