import { formats, isFormat, type Format, type Pilot, type Picks } from './bracket';

const storageKey = 'drift-bracket:tournament:v1';

export type Tournament = {
  input: string;
  format: Format;
  qualification: { pilotCount: number; pilots: Pilot[] };
  picks: Picks;
  activeRound: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPilot(value: unknown): value is Pilot {
  return isRecord(value) && typeof value.name === 'string'
    && typeof value.seed === 'number' && Number.isFinite(value.score);
}

function isPicks(value: unknown): value is Picks {
  return isRecord(value) && Object.values(value).every((pick) =>
    isRecord(pick) && Array.isArray(pick.lineup) && pick.lineup.length === 2
    && pick.lineup.every((seed) => typeof seed === 'number')
    && typeof pick.winner === 'number' && pick.lineup.includes(pick.winner),
  );
}

export function loadTournament(): Tournament | undefined {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (!isRecord(saved) || !isRecord(saved.qualification)) return undefined;
    const { input, format, qualification, picks, activeRound } = saved;
    const { pilotCount, pilots } = qualification;
    if (
      typeof input !== 'string'
      || !isFormat(format)
      || !Array.isArray(pilots)
      || !formats.some((size) => size === pilots.length)
      || typeof pilotCount !== 'number'
      || !Number.isInteger(pilotCount)
      || pilotCount < pilots.length
      || !pilots.every(isPilot)
      || !pilots.every((pilot, index) => pilot.seed === index + 1)
      || !isPicks(picks)
    ) return undefined;

    const roundOptions = Array.from({ length: Math.log2(pilots.length) }, (_, index) => String(index));
    if (pilots.length >= 4) roundOptions.push('bronze');

    return {
      input,
      format,
      qualification: { pilotCount, pilots: pilots.map(({ name, score, seed }) => ({ name, score, seed })) },
      picks,
      activeRound: typeof activeRound === 'string' && roundOptions.includes(activeRound) ? activeRound : '0',
    };
  } catch {
    return undefined;
  }
}

export function saveTournament(tournament: Tournament) {
  localStorage.setItem(storageKey, JSON.stringify(tournament));
}
