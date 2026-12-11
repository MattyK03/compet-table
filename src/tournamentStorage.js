import { formats } from './bracket.js';

const storageKey = 'drift-bracket:tournament:v1';

export function loadTournament() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    const { input, format, qualification, picks, activeRound } = saved ?? {};
    const { pilotCount, pilots } = qualification ?? {};
    if (
      typeof input !== 'string'
      || (format !== 'auto' && !formats.some((size) => String(size) === format))
      || !Array.isArray(pilots)
      || !formats.includes(pilots.length)
      || !Number.isInteger(pilotCount)
      || pilotCount < pilots.length
      || !pilots.every((pilot, index) => pilot?.seed === index + 1
        && typeof pilot.name === 'string' && Number.isFinite(pilot.score))
      || !picks || typeof picks !== 'object' || Array.isArray(picks)
      || !Object.values(picks).every((pick) => Array.isArray(pick?.lineup)
        && pick.lineup.length === 2 && pick.lineup.includes(pick.winner))
    ) return undefined;

    const roundOptions = Array.from({ length: Math.log2(pilots.length) }, (_, index) => String(index));
    if (pilots.length >= 4) roundOptions.push('bronze');

    return {
      input,
      format,
      qualification: { pilotCount, pilots: pilots.map(({ name, score, seed }) => ({ name, score, seed })) },
      picks,
      activeRound: roundOptions.includes(activeRound) ? activeRound : '0',
    };
  } catch {
    return undefined;
  }
}

export function saveTournament(tournament) {
  localStorage.setItem(storageKey, JSON.stringify(tournament));
}
