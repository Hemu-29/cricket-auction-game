import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  formatLakh, nextPrice,
  type AuctionEvent, type Franchise, type Player, type Role,
} from '@cricket/engine';
import type { AuctionHost, AuctionViewModel } from '../host';
import { Backdrop } from '../Backdrop';
import { Portrait, roleLabel } from '../Portrait';
import { announcer, setVoice, sfx } from '../sound';
import { appendCareerRecord } from '../storage';
import type { ReplaySource } from './ReplayViewer';

const REASONS: Record<string, string> = {
  ALREADY_LEADING: 'You are leading',
  INSUFFICIENT_PURSE: 'Not enough purse',
  SQUAD_FULL: 'Squad is full',
  OVERSEAS_FULL: 'Overseas slots full',
  NOT_LIVE: 'Waiting for next lot',
  DEADLINE_PASSED: 'Bidding closed',
  BELOW_MINIMUM: 'Outbid — try again',
  INVALID_INCREMENT: 'Invalid increment',
  STALE_VERSION: 'Out of date',
  PAUSED: 'Auction paused',
  NOT_AUTHORIZED: 'Spectator mode',
  WITHDRAWN: 'Player withdrawn',
};

type Moment = { kind: 'SOLD' | 'UNSOLD' | 'RTM'; player: Player; team?: Franchise; price?: number; key: number };

export function Arena({
  host,
  sound,
  setSound,
  onExit,
  onOpenReplay,
}: {
  host: AuctionHost;
  sound: boolean;
  setSound: (b: boolean) => void;
  onExit: () => void;
  onOpenReplay: (source: ReplaySource) => void;
}) {
  useSyncExternalStore(host.subscribe, host.getVersion);
  const vm = host.state();
  const me = host.userId ? host.franchise(host.userId) : undefined;
  const live = vm.live;
  const lastSeq = useRef(0);
  const goingOnceKey = useRef<string>('');
  const [moment, setMoment] = useState<Moment | null>(null);
  const [voiceOn, setVoiceOn] = useState(true);
  const [inspectFranchiseId, setInspectFranchiseId] = useState<string>(host.userId || vm.franchises[0]!.id);
  const [showHint, setShowHint] = useState(false);
  const [sideTab, setSideTab] = useState<'FEED' | 'CHAT'>('FEED');
  const [flash, setFlash] = useState(0);

  useEffect(() => {
    setVoice(voiceOn);
  }, [voiceOn]);

  useEffect(() => () => announcer.stop(), []);

  useEffect(() => {
    if (host.userId) setInspectFranchiseId(host.userId);
  }, [host.userId]);

  useEffect(() => {
    const fresh = host.eventsSince(lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = vm.sequence;
    for (const e of fresh) {
      if (e.type === 'LOT_OPENED') {
        sfx.lot();
        const p = host.player(String(e.payload.playerId));
        announcer.lotOpened(p.name, roleLabel(p.role), p.basePrice, p.overseas);
      }
      if (e.type === 'BID_ACCEPTED') {
        sfx.bid();
        setFlash((n) => n + 1);
        const fr = host.franchise(String(e.payload.franchiseId));
        announcer.bidAccepted(fr?.name ?? 'Bidder', Number(e.payload.amount));
      }
      if (e.type === 'RTM_OPENED') {
        sfx.lot();
        const fr = host.franchise(String(e.payload.formerFranchiseId));
        const p = host.player(String(e.payload.playerId));
        announcer.rtmOpened(fr?.name ?? 'Former team', p.name, Number(e.payload.provisionalBid));
      }
      if (e.type === 'RTM_MATCHED') {
        const fr = host.franchise(String(e.payload.franchiseId));
        const p = host.player(String(e.payload.playerId));
        announcer.rtmMatched(fr?.name ?? 'Former team', p.name, Number(e.payload.price));
      }
      if (e.type === 'PLAYER_SOLD' || e.type === 'PLAYER_UNSOLD') {
        const p = host.player(String(e.payload.playerId));
        const team = e.type === 'PLAYER_SOLD' ? host.franchise(String(e.payload.franchiseId)) : undefined;
        (e.type === 'PLAYER_SOLD' ? sfx.sold : sfx.unsold)();
        const isRtm = e.payload.acquisitionType === 'RTM';
        if (e.type === 'PLAYER_SOLD' && team && !isRtm) {
          announcer.sold(p.name, team.name, Number(e.payload.price));
        } else if (e.type === 'PLAYER_UNSOLD') {
          announcer.unsold(p.name);
        }
        setMoment({
          kind: isRtm ? 'RTM' : e.type === 'PLAYER_SOLD' ? 'SOLD' : 'UNSOLD',
          player: p,
          team,
          price: e.payload.price as number | undefined,
          key: e.sequence,
        });
      }
    }
  });

  useEffect(() => {
    if (!moment) return;
    const t = setTimeout(() => setMoment(null), 2800);
    return () => clearTimeout(t);
  }, [moment]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (ev.key.toLowerCase() === 'b' && !ev.metaKey && !ev.ctrlKey) void host.humanBid();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [host]);

  if (vm.phase === 'LOBBY') {
    return <MultiplayerLobby host={host} vm={vm} onExit={() => { announcer.stop(); onExit(); }} />;
  }

  if (vm.phase === 'COMPLETE') {
    return <Results host={host} vm={vm} onExit={() => { announcer.stop(); onExit(); }} onOpenReplay={onOpenReplay} />;
  }

  const player = live ? host.player(live.playerId) : vm.rtm ? host.player(vm.rtm.playerId) : null;
  const upcomingId = vm.index + 1 < vm.order.length ? vm.order[vm.index + 1] : undefined;
  const upcomingPlayer = upcomingId ? host.player(upcomingId) : null;
  const leader = live?.leader ? host.franchise(live.leader) : undefined;
  const min = host.minimumBid();
  const block = host.isSpectator
    ? 'NOT_AUTHORIZED'
    : me && min !== null
      ? host.checkBid(me.id, min, Date.now())
      : vm.phase === 'PAUSED'
        ? 'PAUSED'
        : 'NOT_LIVE';
  const youLead = Boolean(me && live?.leader === me.id);
  const lotNo = Math.max(1, vm.index + 1);
  const aiHint = showHint ? host.aiHintForCurrent() : null;
  const inspected = host.franchise(inspectFranchiseId) ?? me ?? vm.franchises[0]!;

  const handleGoingOnce = (secs: number) => {
    if (!live || vm.phase !== 'LIVE') return;
    if (secs === 4 || secs === 2) {
      const k = `${live.playerId}:${vm.sequence}:${secs}`;
      if (goingOnceKey.current !== k) {
        goingOnceKey.current = k;
        if (secs === 4) announcer.goingOnce(live.bid, leader?.name);
        else if (leader) announcer.goingTwice(live.bid);
      }
    }
  };

  return (
    <main className="arena bc-arena">
      <Backdrop hot={Boolean(leader || vm.phase === 'RTM')} />

      <header className="strip">
        <div className="strip-l">
          <strong className="brand">Gavel Night</strong>
          <span className={`badge sm ${vm.ruleset.rulesMode === 'CUSTOM' ? 'custom' : ''}`}>
            {vm.ruleset.rulesMode === 'CUSTOM' ? 'CUSTOM RULES' : vm.ruleset.verification}
          </span>
          {host.roomCode && <span className="badge sm">ROOM {host.roomCode}</span>}
          {!host.connected && <span className="badge sm warn">RECONNECTING…</span>}
        </div>
        <div className="strip-c" aria-live="polite">
          <span className="live-pill">LIVE</span>
          Lot {Math.min(lotNo, vm.order.length)} / {vm.order.length}
          {player?.set ? ` · ${player.set}` : ''}
          {vm.acceleratedStarted ? ' · Accelerated' : ''}
        </div>
        <div className="strip-r">
          {host.mode === 'SOLO' && (
            <button className="ghost" onClick={() => setShowHint((h) => !h)} aria-pressed={showHint}>
              {showHint ? 'Coach on' : 'Coach off'}
            </button>
          )}
          {host.isOwner && (vm.phase === 'PAUSED' ? (
            <button className="ghost" onClick={() => host.resume()}>Resume</button>
          ) : (
            <button className="ghost" onClick={() => host.pause()}>Pause</button>
          ))}
          <button className="ghost" onClick={() => setVoiceOn((v) => !v)} aria-pressed={voiceOn}>
            {voiceOn ? 'Voice on' : 'Voice off'}
          </button>
          <button className="ghost" onClick={() => setSound(!sound)} aria-pressed={sound}>
            {sound ? 'Sound on' : 'Sound off'}
          </button>
          <button className="ghost" onClick={() => { announcer.stop(); onExit(); }}>Leave</button>
        </div>
      </header>

      <div className="bc-layout">
        {/* LEFT RAIL: All Teams Standings & Purses */}
        <aside className="bc-teams" aria-label="Franchise purses and standings">
          <div className="rail-head">
            <span>Franchises</span>
            <small className="muted">Click to inspect</small>
          </div>
          <div className="team-rail-list">
            {vm.franchises.map((f) => {
              const leading = vm.live?.leader === f.id;
              const isMine = f.id === host.userId;
              const isInspected = f.id === inspected.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setInspectFranchiseId(f.id)}
                  className={`bc-team-row ${leading ? 'leading' : ''} ${isMine ? 'mine' : ''} ${isInspected ? 'inspected' : ''}`}
                  style={{ ['--tc' as string]: f.color, ['--ac' as string]: f.accent }}
                >
                  <div className="bc-team-id">
                    {f.logo && <img src={f.logo} alt="" className="desk-logo" />}
                    <div>
                      <div className="bc-team-top">
                        <strong>{f.short}</strong>
                        {isMine && <em className="tag-you">YOU</em>}
                        {leading && <em className="tag-lead">LEADING</em>}
                      </div>
                      <span className="bc-team-name">{f.name}</span>
                    </div>
                  </div>
                  <div className="bc-team-nums">
                    <b>{formatLakh(f.purse)}</b>
                    <span>
                      {f.squad.length}/{vm.ruleset.squadMax} · {f.overseasCount} OS
                      {vm.ruleset.rtm?.enabled ? ` · ${f.rtmRemaining}R` : ''}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* CENTER: Live Stage + Broadcast Lower-Third (Bid Console, Up Next, Ticker) */}
        <section className="bc-center">
          <div className="stage" aria-label="Auction stage">
            <div className="led" style={{ ['--tc' as string]: leader?.color ?? '#6b7a99' }}>
              {vm.phase === 'ACCELERATED_PREP' ? (
                <AcceleratedPanel host={host} vm={vm} />
              ) : vm.phase === 'RTM' && vm.rtm && player ? (
                <RtmStagePanel host={host} vm={vm} player={player} />
              ) : player && live ? (
                <>
                  <div className="led-portrait"><Portrait player={player} shirt={leader?.color} /></div>
                  <div className="led-info">
                    <div className="chips">
                      <span className="chip">{roleLabel(player.role as Role)}</span>
                      <span className="chip">{player.overseas ? `Overseas · ${player.nation}` : 'India'}</span>
                      <span className="chip">{player.capped ? 'Capped' : 'Uncapped'}</span>
                      {player.formerFranchiseId && vm.ruleset.rtm?.enabled && (
                        <span className="chip rtm-chip">RTM: {host.franchise(player.formerFranchiseId)?.short}</span>
                      )}
                    </div>
                    <h2 className="pname">{player.name}</h2>
                    <p className="ptag">{player.tag} · Rating {player.rating}</p>
                    <dl className="prices">
                      <div><dt>Base</dt><dd>{formatLakh(live.basePrice)}</dd></div>
                      <div className={`current ${leader ? 'has' : ''}`} key={flash}>
                        <dt>{leader ? 'Current bid' : 'Opening'}</dt>
                        <dd aria-live="polite">{formatLakh(live.bid ?? live.basePrice)}</dd>
                      </div>
                    </dl>
                    <p className="leader" style={{ ['--tc' as string]: leader?.color ?? 'transparent' }}>
                      {leader ? (
                        <>
                          {leader.logo ? <img src={leader.logo} alt="" className="leader-logo" /> : <span className="dot" />}
                          {leader.name}{youLead ? ' — YOU' : ''}
                        </>
                      ) : 'Waiting for opening bid…'}
                    </p>
                    <PlayerStatsStrip player={player} />
                    {aiHint && (
                      <p className="coach-line">
                        Coach cap: <b>{formatLakh(aiHint.maxValuation)}</b> · {aiHint.explanation}
                      </p>
                    )}
                  </div>
                  <Countdown
                    deadline={live.deadline}
                    total={vm.ruleset.timer.openMs}
                    paused={vm.phase === 'PAUSED'}
                    onSecond={handleGoingOnce}
                  />
                </>
              ) : (
                <div className="led-wait">
                  <p className="kicker">Next lot</p>
                  <p className="pname">Auctioneer is calling the next player…</p>
                </div>
              )}

              {vm.phase === 'PAUSED' && (
                <div className="paused-banner" role="status">
                  <strong>Auction Paused</strong>
                  <span>Timers frozen cleanly{host.isOwner ? ' — click Resume when ready' : ''}</span>
                </div>
              )}

              {moment && (
                <div
                  key={moment.key}
                  className={`moment ${moment.kind.toLowerCase()}`}
                  style={{ ['--tc' as string]: moment.team?.color ?? '#7a8499' }}
                  role="status"
                >
                  <div className="gavel-wrap" aria-hidden="true">
                    <svg className="gavel-svg" viewBox="0 0 120 90">
                      <g className="gavel-arm">
                        <rect x="46" y="10" width="38" height="20" rx="4" fill="#d4a04a" stroke="#fff3c4" strokeWidth="2" />
                        <rect x="41" y="12" width="7" height="16" rx="2" fill="#9a6922" />
                        <rect x="82" y="12" width="7" height="16" rx="2" fill="#9a6922" />
                        <rect x="61" y="29" width="8" height="48" rx="3" fill="#b87c32" />
                      </g>
                      <ellipse cx="32" cy="78" rx="26" ry="6" fill="rgba(255,207,112,.32)" />
                    </svg>
                  </div>
                  <span className="stamp">{moment.kind === 'RTM' ? 'RTM SOLD' : moment.kind}</span>
                  <span className="moment-line">
                    {moment.kind === 'UNSOLD'
                      ? `${moment.player.name} goes unsold`
                      : `${moment.player.name} → ${moment.team!.name} for ${formatLakh(moment.price!)}`}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* LIVE BROADCAST LOWER-THIRD: Broadcast Feed | Up Next | Bid Console */}
          <div className="bc-lower">
            <div className="bc-feed" aria-label="Live broadcast feed">
              <div className="bc-feed-head">
                <span>Broadcast Feed</span>
                {host.mode === 'MULTIPLAYER' && (
                  <div className="ticker-tabs inline">
                    <button className={sideTab === 'FEED' ? 'on' : ''} onClick={() => setSideTab('FEED')}>Feed</button>
                    <button className={sideTab === 'CHAT' ? 'on' : ''} onClick={() => setSideTab('CHAT')}>Chat ({host.chat.length})</button>
                  </div>
                )}
              </div>
              {sideTab === 'FEED' ? <Ticker host={host} vm={vm} /> : <ChatPanel host={host} />}
            </div>

            <div className="bc-upnext" aria-label="Upcoming player">
              <div className="upnext-label">UP NEXT</div>
              {upcomingPlayer ? (
                <div className="upnext-card">
                  <div className="upnext-thumb">
                    <Portrait player={upcomingPlayer} />
                  </div>
                  <div className="upnext-info">
                    <strong>{upcomingPlayer.name}</strong>
                    <span>{roleLabel(upcomingPlayer.role)} · {upcomingPlayer.overseas ? upcomingPlayer.nation : 'India'}</span>
                    <em>Base {formatLakh(upcomingPlayer.basePrice)}{upcomingPlayer.set ? ` · ${upcomingPlayer.set}` : ''}</em>
                  </div>
                </div>
              ) : (
                <div className="upnext-empty">
                  {vm.ruleset.accelerated?.enabled && !vm.acceleratedStarted
                    ? 'Accelerated round next'
                    : 'Final lot on stage'}
                </div>
              )}
            </div>

            <div className="bc-bidbox">
              {me ? (
                <>
                  <div className="bc-bid-meta">
                    <span className="console-team" style={{ ['--tc' as string]: me.color }}>
                      {me.logo && <img src={me.logo} alt="" className="team-logo sm" />}
                      {me.short}
                    </span>
                    <div className="bc-bid-stats">
                      <span>Purse <b>{formatLakh(me.purse)}</b></span>
                      <span>Squad <b>{me.squad.length}/{vm.ruleset.squadMax}</b></span>
                      <span>OS <b>{me.overseasCount}/{vm.ruleset.overseasMax}</b></span>
                    </div>
                  </div>
                  <button
                    className="bid"
                    disabled={block !== null}
                    onClick={() => void host.humanBid()}
                    style={{ ['--tc' as string]: me.color }}
                  >
                    {block === null && min !== null ? <>Bid {formatLakh(min)} <kbd>B</kbd></> : REASONS[block ?? 'NOT_LIVE']}
                  </button>
                </>
              ) : (
                <div className="bc-bid-meta">
                  <span className="badge">SPECTATOR · READ-ONLY</span>
                  <span>Watching {host.roomTitle || 'Live Auction'}</span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT RAIL: Player Squad & All Other Stats */}
        <aside className="bc-squad" aria-label="Squad and team statistics">
          <SquadStatsPanel
            host={host}
            vm={vm}
            franchise={inspected}
            isMine={Boolean(me && inspected.id === me.id)}
            onSelectMine={me ? () => setInspectFranchiseId(me.id) : undefined}
          />
        </aside>
      </div>
    </main>
  );
}

function PlayerStatsStrip({ player }: { player: Player }) {
  const s = player.stats;
  if (!s) {
    return (
      <div className="pstats empty">
        <span className="pstats-badge">LATEST STATS</span>
        <span>IPL Debutant · No prior IPL matches</span>
      </div>
    );
  }
  const tag = s.season ? `IPL ${s.season}` : 'CAREER';
  const items: { k: string; v: string }[] = [];
  if (player.role === 'BOWL') {
    items.push({ k: 'Mat', v: String(s.matches) });
    items.push({ k: 'Wkts', v: String(s.wickets) });
    items.push({ k: 'Econ', v: s.econ });
    items.push({ k: 'Best', v: s.best });
    items.push({ k: 'Career', v: `${s.careerMatches}M · ${s.careerWickets}W` });
  } else if (player.role === 'AR') {
    items.push({ k: 'Mat', v: String(s.matches) });
    items.push({ k: 'Runs', v: String(s.runs) });
    items.push({ k: 'SR', v: s.sr });
    items.push({ k: 'Wkts', v: String(s.wickets) });
    items.push({ k: 'Econ', v: s.econ });
  } else {
    items.push({ k: 'Mat', v: String(s.matches) });
    items.push({ k: 'Runs', v: String(s.runs) });
    items.push({ k: 'Avg', v: s.avg });
    items.push({ k: 'SR', v: s.sr });
    items.push({ k: 'HS', v: s.hs });
    items.push({ k: 'Career', v: `${s.careerMatches}M · ${s.careerRuns}R` });
  }

  return (
    <div className="pstats" aria-label="Latest player statistics">
      <span className="pstats-badge">{tag}</span>
      <div className="pstats-grid">
        {items.map((it) => (
          <div key={it.k}>
            <small>{it.k}</small>
            <b>{it.v}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function SquadStatsPanel({
  host,
  vm,
  franchise,
  isMine,
  onSelectMine,
}: {
  host: AuctionHost;
  vm: AuctionViewModel;
  franchise: Franchise;
  isMine: boolean;
  onSelectMine?: () => void;
}) {
  const groups = useMemo(
    () => (['BAT', 'WK', 'AR', 'BOWL'] as Role[]).map((r) => ({
      r,
      items: franchise.squad.filter((s) => host.player(s.playerId).role === r),
    })),
    [franchise.squad, host],
  );
  const rep = host.squadReport(franchise.id);
  const minSpendPct = rep.minSpendRequired > 0
    ? Math.min(100, Math.round((rep.totalSpent / rep.minSpendRequired) * 100))
    : 100;

  return (
    <div className="squad-panel">
      <div className="squad-head" style={{ ['--tc' as string]: franchise.color }}>
        <div className="squad-title-row">
          {franchise.logo && <img src={franchise.logo} alt="" className="team-logo" />}
          <div>
            <h3>{franchise.name}</h3>
            <span className="muted">{isMine ? 'Your Franchise' : 'Inspecting Rival'}</span>
          </div>
        </div>
        {!isMine && onSelectMine && (
          <button className="ghost sm-btn" onClick={onSelectMine}>My Squad</button>
        )}
      </div>

      <div className="stats-grid">
        <div><small>Purse Left</small><b>{formatLakh(franchise.purse)}</b></div>
        <div><small>Total Spent</small><b>{formatLakh(rep.totalSpent)}</b></div>
        <div><small>Squad</small><b>{rep.size} / {vm.ruleset.squadMax}</b></div>
        <div><small>Overseas</small><b>{rep.overseas} / {vm.ruleset.overseasMax}</b></div>
        {vm.ruleset.rtm?.enabled && <div><small>RTM Left</small><b>{rep.rtmRemaining}</b></div>}
        <div><small>Min Squad</small><b>{rep.meetsMinimum ? 'Met' : `Need ${vm.ruleset.squadMin - rep.size}`}</b></div>
      </div>

      {rep.minSpendRequired > 0 && (
        <div className="spend-bar-wrap">
          <div className="spend-bar-labels">
            <span>Min Spend ({vm.ruleset.minSpendPct}%)</span>
            <b>{formatLakh(rep.totalSpent)} / {formatLakh(rep.minSpendRequired)}</b>
          </div>
          <div className="spend-bar">
            <i style={{ width: `${minSpendPct}%`, background: rep.minSpendMet ? 'var(--good)' : 'var(--brass)' }} />
          </div>
        </div>
      )}

      <div className="role-pills">
        {groups.map((g) => (
          <span key={g.r} className="role-pill">{g.r} <b>{g.items.length}</b></span>
        ))}
      </div>

      {rep.welfareExcessTotal > 0 && (
        <p className="drawer-sum">Welfare-fund excess: {formatLakh(rep.welfareExcessTotal)}</p>
      )}

      <div className="squad-scroll">
        {groups.map((g) => (
          <section key={g.r}>
            <h4>{roleLabel(g.r)} ({g.items.length})</h4>
            {g.items.length === 0 ? (
              <p className="muted empty-role">None yet</p>
            ) : (
              <ul>
                {g.items.map((s) => {
                  const p = host.player(s.playerId);
                  return (
                    <li key={s.playerId}>
                      <span>
                        {p.name}
                        {p.overseas ? ' · OS' : ''}
                        {s.acquisitionType === 'RETENTION' ? ' [RET]' : s.acquisitionType === 'RTM' ? ' [RTM]' : ''}
                      </span>
                      <b>{formatLakh(s.price)}</b>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function RtmStagePanel({ host, vm, player }: { host: AuctionHost; vm: AuctionViewModel; player: Player }) {
  const rtm = vm.rtm!;
  const former = host.franchise(rtm.formerFranchiseId)!;
  const prov = host.franchise(rtm.provisionalWinnerId)!;
  const myId = host.userId;
  const isFormer = !host.isSpectator && myId === former.id;
  const isProv = !host.isSpectator && myId === prov.id;
  const currentPrice = rtm.raisedBid ?? rtm.provisionalBid;
  const step1 = nextPrice(rtm.provisionalBid, vm.ruleset.increments);
  const step2 = nextPrice(step1, vm.ruleset.increments);

  return (
    <>
      <div className="led-portrait"><Portrait player={player} shirt={former.color} /></div>
      <div className="led-info">
        <div className="chips">
          <span className="chip rtm-chip">RIGHT TO MATCH · {rtm.stage}</span>
          <span className="chip">Former: {former.short}</span>
          <span className="chip">Bid Leader: {prov.short}</span>
        </div>
        <h2 className="pname">{player.name}</h2>
        <p className="ptag">
          {rtm.stage === 'DECISION' && `${former.name} can exercise RTM at ${formatLakh(rtm.provisionalBid)}`}
          {rtm.stage === 'RAISE' && `${prov.name} may raise the bid once before ${former.short} matches`}
          {rtm.stage === 'MATCH' && `${former.name} deciding whether to match ${formatLakh(currentPrice)}`}
        </p>
        <div className="rtm-actions">
          {rtm.stage === 'DECISION' && isFormer && (
            <>
              <button className="cta sm-cta" onClick={() => host.rtmDecision(true)}>Exercise RTM ({formatLakh(rtm.provisionalBid)})</button>
              <button className="ghost" onClick={() => host.rtmDecision(false)}>Pass RTM</button>
            </>
          )}
          {rtm.stage === 'RAISE' && isProv && (
            <>
              {step1 <= prov.purse && (
                <button className="cta sm-cta" onClick={() => host.rtmRaise(step1)}>Raise to {formatLakh(step1)}</button>
              )}
              {step2 <= prov.purse && (
                <button className="cta sm-cta" onClick={() => host.rtmRaise(step2)}>Raise to {formatLakh(step2)}</button>
              )}
              <button className="ghost" onClick={() => host.rtmRaise(null)}>Hold at {formatLakh(rtm.provisionalBid)}</button>
            </>
          )}
          {rtm.stage === 'MATCH' && isFormer && (
            <>
              <button className="cta sm-cta" disabled={former.purse < currentPrice} onClick={() => host.rtmMatch(true)}>
                Match {formatLakh(currentPrice)}
              </button>
              <button className="ghost" onClick={() => host.rtmMatch(false)}>Decline</button>
            </>
          )}
          {!isFormer && !isProv && <p className="muted">Waiting for franchise managers to resolve RTM…</p>}
        </div>
      </div>
      <Countdown deadline={rtm.deadline} total={vm.ruleset.rtm?.decisionMs ?? 9000} paused={vm.phase === 'PAUSED'} />
    </>
  );
}

function AcceleratedPanel({ host, vm }: { host: AuctionHost; vm: AuctionViewModel }) {
  const unsold = vm.unsoldIds.map((id) => host.player(id));
  return (
    <div className="accel-panel">
      <div className="accel-head">
        <div>
          <p className="kicker">Main sets complete · Accelerated round</p>
          <h2 className="pname sm-pname">Unsold Player Recall ({unsold.length} available)</h2>
        </div>
        {host.isOwner && (
          <div className="accel-btns">
            <button className="cta sm-cta" onClick={() => host.startAccelerated(false)}>
              {vm.recalledIds.length > 0 ? `Start Accelerated (${vm.recalledIds.length})` : 'Finish Auction'}
            </button>
            {unsold.length > 0 && (
              <button className="ghost" onClick={() => host.startAccelerated(true)}>Recall All ({unsold.length})</button>
            )}
          </div>
        )}
      </div>
      <div className="accel-list">
        {unsold.slice(0, 24).map((p) => {
          const recalled = vm.recalledIds.includes(p.id);
          return (
            <div key={p.id} className={`accel-item ${recalled ? 'recalled' : ''}`}>
              <div>
                <strong>{p.name}</strong>
                <span>{roleLabel(p.role)} · {formatLakh(p.basePrice)} · R{p.rating}</span>
              </div>
              {!host.isSpectator && (
                <button
                  className="ghost sm-btn"
                  disabled={recalled}
                  onClick={() => host.recallPlayer(p.id)}
                >
                  {recalled ? 'Recalled' : 'Recall'}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MultiplayerLobby({ host, vm, onExit }: { host: AuctionHost; vm: AuctionViewModel; onExit: () => void }) {
  const [copied, setCopied] = useState(false);
  const me = host.participants.find((p) => p.clientId === host.clientId);
  const taken = new Map(host.participants.filter((p) => p.franchiseId).map((p) => [p.franchiseId!, p]));
  const inviteUrl = host.inviteToken
    ? `${window.location.origin}/?room=${host.roomCode}&token=${host.inviteToken}`
    : `${window.location.origin}/?room=${host.roomCode}`;

  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <div className="lobby-top">
          <div>
            <p className="kicker">Multiplayer Lobby · Code {host.roomCode}</p>
            <h1 className="title sm">{host.roomTitle || 'Auction Room'}</h1>
          </div>
          <div className="lobby-actions">
            <button
              className="ghost"
              onClick={() => {
                void navigator.clipboard?.writeText(inviteUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? 'Copied Invite Link' : 'Copy Invite Link'}
            </button>
            <button className="ghost" onClick={onExit}>Leave Room</button>
          </div>
        </div>

        <div className="rules-banner">
          <span className={`badge ${vm.ruleset.rulesMode === 'CUSTOM' ? 'custom' : ''}`}>
            {vm.ruleset.rulesMode === 'CUSTOM' ? 'CUSTOM RULES' : vm.ruleset.verification}
          </span>
          <span>{vm.ruleset.label}</span>
          <span>Purse {formatLakh(vm.ruleset.purse)}</span>
          <span>Squad {vm.ruleset.squadMin}–{vm.ruleset.squadMax}</span>
          <span>Max OS {vm.ruleset.overseasMax}</span>
          <span>{vm.ruleset.rtm?.enabled ? `RTM: ${vm.ruleset.rtm.mode}` : 'No RTM'}</span>
        </div>

        {vm.ruleset.customOverrides && vm.ruleset.customOverrides.length > 0 && (
          <div className="override-box">
            <strong>Custom Rule Overrides:</strong>{' '}
            {vm.ruleset.customOverrides.map((o) => `${o.label}: ${String(o.defaultValue)} → ${String(o.customValue)}`).join(' · ')}
          </div>
        )}

        <div className="lobby-grid">
          <section>
            <h2>Select Franchise</h2>
            <div className="picker-grid">
              {vm.franchises.map((f) => {
                const holder = taken.get(f.id);
                const isMine = me?.franchiseId === f.id;
                const locked = Boolean(holder && holder.clientId !== host.clientId);
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={locked || host.isSpectator}
                    className={`pick ${isMine ? 'on' : ''}`}
                    style={{ ['--tc' as string]: f.color }}
                    onClick={() => host.selectFranchise?.(f.id)}
                  >
                    <span className="pick-head">
                      {f.logo && <img src={f.logo} alt="" className="team-logo" />}
                      <span className="pick-code">{f.short}</span>
                    </span>
                    <span className="pick-name">{f.name}</span>
                    <span className="pick-holder">{holder ? holder.displayName : 'AI Fill'}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section>
            <h2>Participants ({host.participants.length})</h2>
            <ul className="part-list">
              {host.participants.map((p) => (
                <li key={p.clientId}>
                  <div>
                    <strong>{p.displayName}</strong>
                    <span className="muted">
                      {' '}· {p.role} {p.franchiseId ? `(${host.franchise(p.franchiseId)?.short})` : ''}
                      {!p.connected ? ' · Offline' : ''}
                    </span>
                  </div>
                  <div className="part-btns">
                    {p.role !== 'SPECTATOR' && <span className={`badge sm ${p.ready ? 'good' : ''}`}>{p.ready ? 'READY' : 'WAITING'}</span>}
                    {host.isOwner && p.clientId !== host.clientId && (
                      <>
                        <button className="ghost sm-btn" onClick={() => host.moderate?.(p.clientId, p.muted ? 'UNMUTE' : 'MUTE')}>
                          {p.muted ? 'Unmute' : 'Mute'}
                        </button>
                        <button className="ghost sm-btn" onClick={() => host.moderate?.(p.clientId, 'KICK')}>Kick</button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="lobby-cta-row">
              {me && me.role !== 'SPECTATOR' && (
                <button className="ghost" onClick={() => host.setReady?.(!me.ready)}>
                  {me.ready ? 'Cancel Ready' : 'Mark Ready'}
                </button>
              )}
              {host.isOwner && (
                <button className="cta" onClick={() => host.start()}>
                  Start Auction Now
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

function Countdown({
  deadline,
  total,
  paused,
  onSecond,
}: {
  deadline: number;
  total: number;
  paused: boolean;
  onSecond?: (secs: number) => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (paused) return;
    let r = 0;
    const f = () => { setNow(Date.now()); r = requestAnimationFrame(f); };
    r = requestAnimationFrame(f);
    return () => cancelAnimationFrame(r);
  }, [paused]);
  const left = Math.max(0, deadline - now);
  const frac = Math.min(1, left / Math.max(1, total));
  const secs = Math.ceil(left / 1000);
  useEffect(() => {
    if (!paused) onSecond?.(secs);
  }, [secs, paused]); // eslint-disable-line react-hooks/exhaustive-deps

  const C = 2 * Math.PI * 44;
  return (
    <div className={`clock ${secs <= 3 ? 'urgent' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="44" className="track" />
        <circle cx="50" cy="50" r="44" className="arc" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
      </svg>
      <span>{paused ? 'II' : secs}</span>
    </div>
  );
}

function describe(e: AuctionEvent, host: AuctionHost): string | null {
  const nm = (id: unknown) => host.franchise(String(id))?.short ?? '?';
  const pl = (id: unknown) => host.player(String(id)).name;
  switch (e.type) {
    case 'LOT_OPENED': return `Up next: ${pl(e.payload.playerId)}`;
    case 'BID_ACCEPTED': return `${nm(e.payload.franchiseId)} bids ${formatLakh(e.payload.amount as number)}`;
    case 'RTM_OPENED': return `RTM window: ${nm(e.payload.formerFranchiseId)} for ${pl(e.payload.playerId)}`;
    case 'RTM_EXERCISED': return `${nm(e.payload.formerFranchiseId)} exercised RTM`;
    case 'RTM_RAISED': return `${nm(e.payload.provisionalWinnerId)} raised to ${formatLakh(e.payload.raisedBid as number)}`;
    case 'RTM_MATCHED': return `RTM matched by ${nm(e.payload.franchiseId)} at ${formatLakh(e.payload.price as number)}`;
    case 'PLAYER_SOLD': return `SOLD · ${pl(e.payload.playerId)} → ${nm(e.payload.franchiseId)} (${formatLakh(e.payload.price as number)})`;
    case 'PLAYER_UNSOLD': return `UNSOLD · ${pl(e.payload.playerId)}`;
    case 'PLAYER_WITHDRAWN': return `WITHDRAWN · ${pl(e.payload.playerId)}`;
    default: return null;
  }
}

function Ticker({ host, vm }: { host: AuctionHost; vm: AuctionViewModel }) {
  const rows = vm.events.slice(-30).map((e) => ({ e, t: describe(e, host) })).filter((r) => r.t).slice(-5).reverse();
  return <ol className="feed-list">{rows.map(({ e, t }) => <li key={e.sequence} className={e.type.toLowerCase()}>{t}</li>)}</ol>;
}

function ChatPanel({ host }: { host: AuctionHost }) {
  const [text, setText] = useState('');
  return (
    <div className="chat-panel">
      <ol className="chat-log">
        {host.chat.slice(-15).map((m) => (
          <li key={m.id}>
            <b>{m.displayName}:</b> {m.text}
          </li>
        ))}
      </ol>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          host.sendChat?.(text);
          setText('');
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Room chat…"
          maxLength={200}
        />
        <button type="submit" className="ghost sm-btn">Send</button>
      </form>
    </div>
  );
}

function Results({
  host,
  vm,
  onExit,
  onOpenReplay,
}: {
  host: AuctionHost;
  vm: AuctionViewModel;
  onExit: () => void;
  onOpenReplay: (source: ReplaySource) => void;
}) {
  const strength = (f: Franchise) =>
    f.squad.map((s) => host.player(s.playerId).rating).sort((x, y) => y - x).slice(0, 11).reduce((s, v) => s + v, 0);
  const table = [...vm.franchises].sort((x, y) => strength(y) - strength(x));
  const me = host.userId ? host.franchise(host.userId) : table[0];
  const [inspectId, setInspectId] = useState(me?.id ?? table[0]!.id);
  const inspected = host.franchise(inspectId) ?? table[0]!;
  const rep = me ? host.squadReport(me.id) : null;
  const rank = me ? table.findIndex((f) => f.id === me.id) + 1 : 0;
  const buys = vm.results
    .filter((r) => r.outcome === 'SOLD')
    .sort((x, y) => (y.price ?? 0) - (x.price ?? 0))
    .slice(0, 6);

  useEffect(() => {
    if (!me || !rep) return;
    appendCareerRecord({
      id: `${vm.seed}-${me.id}-${vm.events.length}`,
      playedAt: Date.now(),
      mode: host.mode,
      seasonTitle: vm.ruleset.label,
      rulesMode: vm.ruleset.rulesMode,
      franchiseId: me.id,
      franchiseName: me.name,
      rank,
      squadSize: me.squad.length,
      purseLeft: me.purse,
      meetsMinimum: rep.meetsMinimum && rep.minSpendMet,
      seed: vm.seed,
    });
  }, [host.mode, me, rank, rep, vm.events.length, vm.ruleset.label, vm.ruleset.rulesMode, vm.seed]);

  const handleOpenReplay = () => {
    onOpenReplay({
      title: vm.ruleset.label,
      init: {
        ruleset: vm.ruleset,
        franchises: vm.franchises.map((f) => ({ id: f.id, name: f.name, short: f.short, color: f.color, accent: f.accent, logo: f.logo, human: f.human })),
        players: [...vm.playersById.values()],
        seed: vm.seed,
        retentions: vm.franchises.flatMap((f) =>
          f.squad
            .filter((s) => s.acquisitionType === 'RETENTION')
            .map((s) => ({
              franchiseId: f.id,
              playerId: s.playerId,
              retentionType: host.player(s.playerId).capped ? ('CAPPED' as const) : ('UNCAPPED' as const),
              deduction: s.price,
            }))
        ),
      },
      events: vm.events,
    });
  };

  return (
    <main className="results">
      <Backdrop hot={false} />
      <div className="results-inner">
        <p className="kicker">Hammer down · Seed {vm.seed}</p>
        <h1 className="title sm">Auction complete</h1>
        {me && rep && (
          <p className="lede">
            You finished #{rank} of {vm.franchises.length} on top-11 rating strength.{' '}
            {rep.meetsMinimum ? 'Squad meets minimum size.' : `${vm.ruleset.squadMin - rep.size} short of ${vm.ruleset.squadMin}-player minimum.`}
            {rep.minSpendRequired > 0 && ` Minimum spend: ${rep.minSpendMet ? 'met' : 'short'}.`}
          </p>
        )}
        <div className="res-actions">
          <button className="cta" onClick={handleOpenReplay}>Open Replay Viewer</button>
          <button className="ghost" onClick={onExit}>Back to Hub</button>
        </div>

        <div className="res-grid">
          <section>
            <h2>League table (click team to inspect)</h2>
            <ol className="table">
              {table.map((f, i) => {
                const frRep = host.squadReport(f.id);
                return (
                  <li
                    key={f.id}
                    className={`${f.id === me?.id ? 'mine' : ''} ${f.id === inspectId ? 'inspecting' : ''}`}
                    style={{ ['--tc' as string]: f.color, cursor: 'pointer' }}
                    onClick={() => setInspectId(f.id)}
                  >
                    <span>{i + 1}</span>
                    <b className="pick-head">{f.logo && <img src={f.logo} alt="" className="team-logo sm" />}{f.name}</b>
                    <span>{f.squad.length} pl · {frRep.meetsMinimum ? 'OK' : 'Short'}</span>
                    <span>{formatLakh(f.purse)} left</span>
                    <span>{strength(f)}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <section>
            <h2>Biggest buys</h2>
            <ol className="table">
              {buys.map((b) => (
                <li key={b.playerId}>
                  <b>{host.player(b.playerId).name}</b>
                  <span>{host.franchise(b.franchiseId!)?.short} {b.acquisitionType === 'RTM' ? '(RTM)' : ''}</span>
                  <span>{formatLakh(b.price!)}</span>
                </li>
              ))}
            </ol>
            <h2>{inspected.name} Squad ({inspected.squad.length})</h2>
            <ul className="squad-list">
              {inspected.squad.map((s) => {
                const p = host.player(s.playerId);
                return (
                  <li key={s.playerId}>
                    <span>
                      {p.name} · {roleLabel(p.role)}
                      {s.acquisitionType === 'RETENTION' ? ' [RET]' : s.acquisitionType === 'RTM' ? ' [RTM]' : ''}
                    </span>
                    <b>{formatLakh(s.price)}</b>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}
