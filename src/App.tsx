import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowDownToLine, ArrowUpRight, Check, ChevronDown, Clipboard, CornerDownRight,
  Flag, GitFork, Info, ListOrdered, MousePointer2, Swords, Trophy,
} from 'lucide-react';
import { toCanvas } from 'html-to-image';
import {
  bracketColumns, buildBracket, example, formats, isFormat, loserOf, pairsToText,
  parseQualification, roundName, seedBracket, type BracketMatch, type Direction,
  type Format, type Pilot,
} from './bracket';
import { loadTournament, saveTournament, type Tournament } from './tournamentStorage';

const rulesUrl = 'https://rdsgp.com/docs/%D0%A0%D0%95%D0%93%D0%9B%D0%90%D0%9C%D0%95%D0%9D%D0%A2%20RDS%20GP%202024_18.06.24.pdf#page=31';
const numberLabel = (number: number) => String(number).padStart(2, '0');

type DownloadScope = { urls: Map<string, number>; rendering: boolean };
type MatchProps = {
  match: BracketMatch;
  onPick: (match: BracketMatch, pilot: Pilot) => void;
  final?: boolean;
  bronze?: boolean;
};

async function renderPng(chart: HTMLDivElement): Promise<Blob | null> {
  const canvas = await toCanvas(chart, { pixelRatio: 2, backgroundColor: '#17141f' });
  try {
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function releaseDownload(urls: Map<string, number>, url: string) {
  window.clearTimeout(urls.get(url));
  urls.delete(url);
  URL.revokeObjectURL(url);
}

function Match({ match, onPick, final = false, bronze = false }: MatchProps) {
  const ready = match.participants.every(Boolean);
  return (
    <div className={`match ${final ? 'match-final' : ''}`}>
      <div className="match-label">
        {bronze ? <><Flag size={12} /> За 3-е место</> : `Заезд ${numberLabel(match.number)}`}
      </div>
      <div className="match-card">
        {match.participants.map((pilot, index) => {
          const winner = pilot && match.winner === pilot;
          const source = match.sources[index];
          return (
            <button
              type="button"
              className={`pilot ${pilot ? '' : 'pilot-empty'} ${winner ? 'pilot-winner' : ''}`}
              key={index}
              disabled={!ready}
              aria-pressed={Boolean(winner)}
              aria-label={pilot && ready ? `Заезд ${match.number}. Победитель: ${pilot.name}` : undefined}
              onClick={pilot ? () => onPick(match, pilot) : undefined}
              title={pilot?.name}
            >
              <span className="pilot-seed">{pilot ? numberLabel(pilot.seed) : '–'}</span>
              <span className="pilot-name">
                {pilot?.name ?? `${bronze ? 'Проигравший' : 'Победитель'} №${source.number}`}
              </span>
              <span className="pilot-score">{pilot?.score}</span>
              {winner && <Trophy className="pilot-trophy" size={14} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Podium({ final, bronze }: { final: BracketMatch; bronze?: BracketMatch }) {
  const champion = final.winner;
  const runnerUp = loserOf(final);
  const places = bronze ? [champion, runnerUp, bronze.winner] : [champion, runnerUp];

  return (
    <section className="panel podium" aria-labelledby="podium-title">
      <div className="panel-heading">
        <div className="section-title">
          <span className="section-icon"><Trophy size={19} aria-hidden="true" /></span>
          <h2 id="podium-title">Подиум</h2>
        </div>
      </div>
      <ol className={`podium-places ${bronze ? '' : 'podium-two'}`} aria-live="polite">
        {places.map((pilot, index) => (
          <li className={`podium-place podium-place-${index + 1}`} key={index}>
            <span className="podium-rank">{index + 1}-е место</span>
            <span className="podium-pilot" title={pilot?.name}>{pilot?.name ?? '—'}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Connectors({ matches, height, direction }: { matches: BracketMatch[]; height: number; direction: Direction }) {
  const step = height / matches.length;
  const paths = matches.map((match, index) => {
    const start = step * (index + 0.5);
    const end = matches.length === 1 ? start : step * (2 * Math.floor(index / 2) + 1);
    return { id: match.id, active: Boolean(match.winner), d: `M 0,${start} H 50 V ${end} H 100` };
  });
  return (
    <svg className={`connectors connectors-${direction}`} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {paths.map(({ id, d }) => <path key={id} d={d} />)}
      {paths.filter(({ active }) => active).map(({ id, d }) => <path key={id} d={d} className="active" />)}
    </svg>
  );
}

function App() {
  const [tournament, setTournament] = useState<Tournament>(() => {
    const saved = loadTournament();
    if (saved) return saved;

    const ranking = parseQualification(example);
    return {
      input: example,
      format: 'auto',
      qualification: { pilotCount: ranking.length, pilots: seedBracket(ranking, 'auto') },
      picks: {},
      activeRound: '0',
    };
  });
  const { input, format, qualification, picks, activeRound } = tournament;
  const { pilotCount, pilots } = qualification;
  const [storageError, setStorageError] = useState(false);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const chartRef = useRef<HTMLDivElement>(null);
  const pairTextRef = useRef<HTMLTextAreaElement>(null);
  const lastStorageAttempt = useRef(tournament);
  const downloadScope = useRef<DownloadScope>(null);
  const { rounds, bronze, final } = buildBracket(pilots, picks);
  const size = pilots.length;
  const mirrored = size >= 16;
  const columns = bracketColumns(rounds, mirrored);
  const height = Math.max(256, columns[0].matches.length * 102);
  const chartStyle: CSSProperties & { '--columns': number; '--track-height': string } = {
    '--columns': columns.length,
    '--track-height': `${height}px`,
  };
  const stageSize = (index: number) => size / 2 ** index;
  const selectedMatches = activeRound === 'bronze' && bronze ? [bronze] : rounds[Number(activeRound)] ?? [];
  const pairText = pairsToText(selectedMatches);
  const completed = rounds.flat().filter((match) => match.winner).length;
  const inputCount = input.split(/\r?\n/).filter((line) => line.trim()).length;

  useLayoutEffect(() => {
    if (lastStorageAttempt.current === tournament) return;
    lastStorageAttempt.current = tournament;

    try {
      saveTournament(tournament);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [tournament]);

  useLayoutEffect(() => {
    const scope: DownloadScope = { urls: new Map(), rendering: false };
    downloadScope.current = scope;

    return () => {
      downloadScope.current = null;
      for (const url of scope.urls.keys()) releaseDownload(scope.urls, url);
    };
  }, []);

  function generate(text: string, selectedFormat: Format) {
    try {
      const ranking = parseQualification(text);
      setTournament({
        input: text,
        format: selectedFormat,
        qualification: { pilotCount: ranking.length, pilots: seedBracket(ranking, selectedFormat) },
        picks: {},
        activeRound: '0',
      });
      setError('');
      setExportMessage('');
      setCopyMessage('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось сформировать сетку.');
    }
  }

  function pickWinner(match: BracketMatch, pilot: Pilot) {
    const [first, second] = match.participants;
    if (!first || !second) return;

    setTournament((previous) => {
      const updated = { ...previous.picks };
      if (match.winner === pilot) delete updated[match.id];
      else {
        updated[match.id] = {
          lineup: [first.seed, second.seed],
          winner: pilot.seed,
        };
      }

      const next = buildBracket(pilots, updated);
      const matches = next.bronze ? [...next.rounds.flat(), next.bronze] : next.rounds.flat();
      const validPicks = Object.fromEntries(matches.filter(({ winner }) => winner).map(({ id }) => [id, updated[id]]));
      return { ...previous, picks: validPicks };
    });
    setCopyMessage('');
  }

  async function downloadPng() {
    const scope = downloadScope.current;
    const chart = chartRef.current;
    if (!scope || scope.rendering || !chart) return;

    scope.rendering = true;
    setExporting(true);
    setExportMessage('');
    let url: string | undefined;
    try {
      const blob = await renderPng(chart);
      if (downloadScope.current !== scope) return;
      if (!blob) throw new Error('Empty image');

      const link = document.createElement('a');
      const objectUrl = URL.createObjectURL(blob);
      url = objectUrl;
      // Keep the URL valid while the browser starts saving the file.
      scope.urls.set(objectUrl, window.setTimeout(() => releaseDownload(scope.urls, objectUrl), 10_000));
      link.href = objectUrl;
      link.download = `drift-bracket-top-${size}.png`;
      link.click();
    } catch {
      if (url) releaseDownload(scope.urls, url);
      if (downloadScope.current === scope) setExportMessage('Не удалось скачать PNG. Попробуйте ещё раз.');
    } finally {
      scope.rendering = false;
      if (downloadScope.current === scope) setExporting(false);
    }
  }

  async function copyPairs() {
    try {
      await navigator.clipboard.writeText(pairText);
      if (pairTextRef.current?.value === pairText) setCopyMessage('Скопировано');
    } catch {
      const field = pairTextRef.current;
      if (field?.value !== pairText) return;
      field.focus();
      field.select();
      setCopyMessage('Текст выделен. Скопируйте его с клавиатуры.');
    }
  }

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <div className="brand"><div className="brand-mark"><GitFork size={21} strokeWidth={2.2} /></div><span>DRIFT<span className="brand-accent">BRACKET</span></span></div>
          <a className="rules-link" href={rulesUrl} target="_blank" rel="noreferrer">Регламент RDS <ArrowUpRight size={15} /></a>
        </div>
      </header>

      <main className="shell main">
        <div className="hero">
          <h1>Турнирная <span>сетка</span></h1>
          <p>Посев по квалификации и результаты парных заездов.</p>
        </div>

        <div className={`workspace ${mirrored ? 'workspace-mirrored' : ''}`}>
          <aside className="sidebar">
            <section className="panel qualification" aria-labelledby="qual-title">
              <div className="section-title">
                <span className="section-icon"><ListOrdered size={20} /></span>
                <div><h2 id="qual-title">Квалификация</h2><p>Лучшие баллы пилотов</p></div>
              </div>
              <form onSubmit={(event) => { event.preventDefault(); generate(input, format); }}>
                <div className="qualification-input">
                  <div className="field-bar">
                    <label htmlFor="qualification">Список пилотов</label>
                    <button className="text-button" type="button" onClick={() => generate(example, 'auto')}>Загрузить пример</button>
                  </div>
                  <textarea
                    id="qualification"
                    value={input}
                    aria-describedby={error ? 'input-hint input-error' : 'input-hint'}
                    aria-invalid={Boolean(error)}
                    onChange={(event) => {
                      const value = event.target.value;
                      setTournament((previous) => ({ ...previous, input: value }));
                      setError('');
                    }}
                    placeholder={'Sideways 97.5\nNight Shift 89'}
                    spellCheck="false"
                  />
                  <div className="input-hint" id="input-hint"><span>Формат: ник и балл на строку</span><span>{inputCount}</span></div>
                </div>
                <div className="qualification-controls">
                  <label className="format-label" htmlFor="format">Размер сетки</label>
                  <div className="select-wrap">
                    <select id="format" value={format} onChange={(event) => {
                      const value = event.target.value;
                      if (!isFormat(value)) return;
                      setTournament((previous) => ({ ...previous, format: value }));
                      setError('');
                    }}>
                      <option value="auto">Максимальный полный топ</option>
                      {formats.map((item) => <option key={item} value={item}>Топ-{item}</option>)}
                    </select>
                    <ChevronDown size={16} aria-hidden="true" />
                  </div>
                  {error && <p className="error" id="input-error" role="alert">{error}</p>}
                  <button className="primary-button" type="submit"><GitFork size={17} /> Сформировать сетку</button>
                  {storageError && <p className="error" role="alert">Браузер не сохранил изменения. После перезагрузки они могут пропасть.</p>}
                </div>
              </form>
            </section>

            <div className="rules-note">
              <Info size={17} />
              <div>
                <h3>Как считается посев</h3>
                <p>Первый номер едет с последним. Для каждого ника берётся лучший балл. При равенстве выше пилот, чья строка с этим баллом ниже в списке.</p>
              </div>
            </div>
          </aside>

          <div className="results">
            <section className="panel bracket" aria-labelledby="bracket-title">
              <div className="panel-heading">
                <div className="section-title">
                  <span className="section-icon"><GitFork size={19} /></span>
                  <div><h2 id="bracket-title">Сетка заездов</h2><p>Топ-{size} <span className="metadata-dot">·</span> {size}{pilotCount > size && ` из ${pilotCount}`} пилотов</p></div>
                </div>
                <button className="secondary-button" type="button" onClick={downloadPng} disabled={exporting}>
                  <ArrowDownToLine size={17} /> {exporting ? 'Экспорт…' : 'Скачать PNG'}
                </button>
              </div>
              {exportMessage && <p className="export-error error" role="alert">{exportMessage}</p>}
              <div className="chart-scroll" tabIndex={0} aria-label="Сетка с горизонтальной прокруткой">
                <div className={`chart ${mirrored ? 'chart-mirrored' : ''}`} ref={chartRef} style={chartStyle}>
                  {columns.map(({ matches, round, direction }) => {
                    const last = direction === null;
                    return (
                      <div className="round" key={`${round}-${direction}`}>
                        <div className={`round-heading ${last ? 'round-heading-final' : ''}`}>
                          {last && <Trophy size={15} />}
                          {roundName(stageSize(round), round)}
                        </div>
                        <div className="round-matches">
                          {matches.map((match) => (
                            <Match key={match.id} match={match} onPick={pickWinner} final={last} />
                          ))}
                          {!last && <Connectors matches={matches} height={height} direction={direction} />}
                          {last && bronze && <div className="bronze"><Match match={bronze} onPick={pickWinner} bronze /></div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="bracket-footer">
                <span><MousePointer2 size={15} /> Нажмите на пилота, чтобы выбрать победителя</span>
                <span className="progress" aria-live="polite">
                  <span className="status-dot" /> Завершено {completed} из {size - 1}
                </span>
              </div>
            </section>

            <Podium final={final} bronze={bronze} />

            <section className="panel pairs" aria-labelledby="pairs-title">
              <div className="panel-heading">
                <div className="section-title">
                  <span className="section-icon"><Swords size={19} /></span>
                  <div><h2 id="pairs-title">Пары текстом</h2><p>Одна пустая строка между парами</p></div>
                </div>
                <div className="pairs-actions">
                  <div className="select-wrap">
                    <select aria-label="Раунд для вывода пар" value={activeRound} onChange={(event) => {
                      const value = event.target.value;
                      setTournament((previous) => ({ ...previous, activeRound: value }));
                      setCopyMessage('');
                    }}>
                      {rounds.map((_, index) => <option value={index} key={index}>{roundName(stageSize(index), index)}</option>)}
                      {bronze && <option value="bronze">За 3-е место</option>}
                    </select>
                    <ChevronDown size={16} aria-hidden="true" />
                  </div>
                  <button type="button" className="secondary-button" disabled={!pairText} onClick={copyPairs}>
                    {copyMessage === 'Скопировано' ? <Check size={16} /> : <Clipboard size={16} />}
                    {copyMessage === 'Скопировано' ? copyMessage : 'Копировать'}
                  </button>
                </div>
              </div>
              {pairText ? <textarea ref={pairTextRef} className="pair-output" aria-label="Список пар" readOnly value={pairText} rows={Math.min(8, pairText.split('\n').length)} /> :
                <p className="empty-pairs"><CornerDownRight size={17} /> Пары появятся после выбора победителей предыдущего раунда.</p>}
              <span className="live-message" aria-live="polite">{copyMessage}</span>
            </section>
          </div>
        </div>
      </main>
    </>
  );
}

export default App;
