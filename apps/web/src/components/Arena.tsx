import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  formatLakh, nextPrice,
  type AuctionEvent, type Franchise, type Player, type Role,
} from '@cricket/engine';
import type { AuctionHost, AuctionViewModel } from '../host';
import { Backdrop } from '../Backdrop';
import { Portrait, roleLabel } from '../Portrait';
import { CountryFlag, OverseasBadge } from './Flags';
import { announcer, isOutcomeSpeaking, setVoice, sfx } from '../sound';
import { appendCareerRecord } from '../storage';
import type { ReplaySource } from './ReplayViewer';

const REASONS: Record<string, string> = {
  ALREADY_LEADING: 'You are leading',
  INTRO_ANNOUNCING: 'Announcing player…',
  PASSED: 'Passed this player',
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

/* Solid broadcast icons for top-right action buttons */
function IconCoach() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M10 2a6 6 0 0 0-3.7 10.7c.5.4.7.9.7 1.5V15h6v-.8c0-.6.2-1.1.7-1.5A6 6 0 0 0 10 2Zm-2.5 14.5A1.5 1.5 0 0 0 9 18h2a1.5 1.5 0 0 0 1.5-1.5v-.5h-5v.5Z" />
    </svg>
  );
}
function IconPause() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <rect x="4.5" y="3.5" width="4" height="13" rx="1.2" />
      <rect x="11.5" y="3.5" width="4" height="13" rx="1.2" />
    </svg>
  );
}
function IconPlay() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M5.5 3.6a1 1 0 0 1 1.5-.86l9 5.4a1 1 0 0 1 0 1.72l-9 5.4A1 1 0 0 1 5.5 14.4V3.6Z" />
    </svg>
  );
}
function IconMic({ off }: { off?: boolean }) {
  return off ? (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M10 2a3 3 0 0 0-3 3v4a3 3 0 0 0 5.1 2.1L7 6v-.5h.1l8.2 8.2-.9.9-2-2A5 5 0 0 1 10.8 14v2h2.7a.8.8 0 1 1 0 1.5h-7a.8.8 0 1 1 0-1.5h2.7v-2a5 5 0 0 1-4.2-4.9.8.8 0 0 1 1.5 0 3.5 3.5 0 0 0 4.6 3.3l-1.2-1.2A3 3 0 0 1 7 9V7.5L3.4 3.9l1-.9L17 15.6l-1 .9L13.5 14A5 5 0 0 0 15 9.1a.8.8 0 1 0-1.5 0 3.5 3.5 0 0 1-.8 2.2l-1-1A3 3 0 0 0 13 9V5a3 3 0 0 0-3-3Z" />
    </svg>
  ) : (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M10 2a3 3 0 0 0-3 3v4a3 3 0 1 0 6 0V5a3 3 0 0 0-3-3Zm-5 7.1a.8.8 0 1 1 1.5 0 3.5 3.5 0 1 0 7 0 .8.8 0 1 1 1.5 0 5 5 0 0 1-4.2 4.9V16h2.7a.8.8 0 1 1 0 1.5h-7a.8.8 0 1 1 0-1.5h2.7v-2A5 5 0 0 1 5 9.1Z" />
    </svg>
  );
}
function IconSound({ off }: { off?: boolean }) {
  return off ? (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M9.6 3.4 5.5 7H3a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h2.5l4.1 3.6a.8.8 0 0 0 1.3-.6V4a.8.8 0 0 0-1.3-.6Zm6.6 4.2-1.1-1.1-1.8 1.9-1.9-1.9-1.1 1.1 1.9 1.9-1.9 1.9 1.1 1.1 1.9-1.9 1.8 1.9 1.1-1.1-1.9-1.9 1.9-1.9Z" />
    </svg>
  ) : (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M9.6 3.4 5.5 7H3a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h2.5l4.1 3.6a.8.8 0 0 0 1.3-.6V4a.8.8 0 0 0-1.3-.6Zm3.6 2.5a.8.8 0 0 0-.2 1.1 4.4 4.4 0 0 1 0 6 .8.8 0 1 0 1.2 1 6 6 0 0 0 0-8 .8.8 0 0 0-1-.1Zm2.3-2.1a.8.8 0 0 0-.2 1.1 7.4 7.4 0 0 1 0 10.2.8.8 0 1 0 1.2 1 9 9 0 0 0 0-12.2.8.8 0 0 0-1-.1Z" />
    </svg>
  );
}
function IconExit() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M4 3a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6a1 1 0 1 0 0-2H4V5h6a1 1 0 1 0 0-2H4Zm9.3 3.3a.8.8 0 0 0 0 1.1l1.8 1.8H8a.8.8 0 1 0 0 1.6h7.1l-1.8 1.8a.8.8 0 1 0 1.1 1.1l3.2-3.2a.8.8 0 0 0 0-1.1l-3.2-3.2a.8.8 0 0 0-1.1 0Z" />
    </svg>
  );
}
function IconChat() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M3 4.5A2.5 2.5 0 0 1 5.5 2h9A2.5 2.5 0 0 1 17 4.5v7A2.5 2.5 0 0 1 14.5 14H8.6l-3.5 3.1A.8.8 0 0 1 3.8 16.5V14A2.5 2.5 0 0 1 3 12V4.5Z" />
    </svg>
  );
}
export function BrandLogo() {
  return (
    <span className="brand-lockup">
      <span className="brand-emblem" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M12 2L4 5.5V11.5C4 16.8 7.4 21.4 12 22.8C16.6 21.4 20 16.8 20 11.5V5.5L12 2Z" fill="#0b1f4b" stroke="#fbbf24" strokeWidth="1.6" />
          <path d="M9 8.5L14.5 14M12.5 6.5L16.5 10.5M7.5 16.5H13.5" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
      <strong className="brand">Gavel Night</strong>
    </span>
  );
}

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
  const [autoWinPlayerId, setAutoWinPlayerId] = useState<string | null>(null);
  const autoWinInFlight = useRef(false);
  const [sideTab, setSideTab] = useState<'FEED' | 'CHAT'>(() => (host.mode === 'MULTIPLAYER' ? 'CHAT' : 'FEED'));
  const [mobileTab, setMobileTab] = useState<'LIVE' | 'TEAMS' | 'SQUAD' | 'QUEUE'>('LIVE');
  const [chatOpen, setChatOpen] = useState(false);
  const [seenChat, setSeenChat] = useState(0);
  const [flash, setFlash] = useState(0);

  useEffect(() => {
    if (chatOpen || sideTab === 'CHAT') {
      setSeenChat(host.chat.length);
    }
  }, [chatOpen, sideTab, host.chat.length]);

  const unreadChat = Math.max(0, host.chat.length - seenChat);
  const latestChat = host.chat.length > 0 ? host.chat[host.chat.length - 1]! : null;
  const latestFranchise = latestChat?.franchiseId ? host.franchise(latestChat.franchiseId) : undefined;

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
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      if ((elapsed >= 2600 && !isOutcomeSpeaking()) || elapsed >= 10500) {
        setMoment(null);
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [moment]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (ev.key.toLowerCase() === 'b' && !ev.metaKey && !ev.ctrlKey) void host.humanBid();
      if (ev.key.toLowerCase() === 'p' && !ev.metaKey && !ev.ctrlKey) host.passLot();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [host]);

  useEffect(() => {
    if (vm.phase === 'RTM' || vm.phase === 'ACCELERATED_PREP') {
      setMobileTab('LIVE');
    }
  }, [vm.phase]);

  const min = host.minimumBid();
  const hostNow = host.now?.() ?? Date.now();
  const block = host.isSpectator
    ? 'NOT_AUTHORIZED'
    : me && min !== null
      ? host.checkBid(me.id, min, hostNow)
      : vm.phase === 'PAUSED'
        ? 'PAUSED'
        : 'NOT_LIVE';
  const introHold = Boolean(host.introHold);
  const youLead = Boolean(me && live?.leader === me.id);
  const autoWinActive = Boolean(live && vm.phase === 'LIVE' && autoWinPlayerId === live.playerId);

  // Clear Must-Win when lot closes, changes, or player passes/hits a hard limit
  useEffect(() => {
    if (!live || vm.phase !== 'LIVE') {
      if (autoWinPlayerId !== null) setAutoWinPlayerId(null);
      return;
    }
    if (autoWinPlayerId && autoWinPlayerId !== live.playerId) {
      setAutoWinPlayerId(null);
      return;
    }
    if (autoWinActive && block !== null && block !== 'ALREADY_LEADING') {
      setAutoWinPlayerId(null);
    }
  }, [live?.playerId, vm.phase, autoWinPlayerId, autoWinActive, block]);

  // Automatically counter-bid through the authoritative bid path 1–2s after someone else bids
  useEffect(() => {
    if (!autoWinActive || !live || !me || block !== null || youLead) return;
    if (autoWinInFlight.current) return;
    const rawDelay = live.bid === null ? 350 : 1100 + Math.floor(Math.random() * 850);
    const curNow = host.now?.() ?? Date.now();
    const remaining = Math.max(250, live.deadline - curNow - 550);
    const delayMs = Math.min(rawDelay, remaining);
    const t = window.setTimeout(() => {
      if (autoWinInFlight.current) return;
      autoWinInFlight.current = true;
      void Promise.resolve(host.humanBid()).finally(() => {
        autoWinInFlight.current = false;
      });
    }, delayMs);
    return () => window.clearTimeout(t);
  }, [autoWinActive, live?.playerId, live?.bid, live?.leader, vm.sequence, block, youLead, me, host]);

  if (vm.phase === 'LOBBY') {
    return <MultiplayerLobby host={host} vm={vm} onExit={onExit} />;
  }

  if (vm.phase === 'COMPLETE') {
    return <Results host={host} vm={vm} onExit={() => { announcer.stop(); onExit(); }} onOpenReplay={onOpenReplay} />;
  }

  const player = live ? host.player(live.playerId) : vm.rtm ? host.player(vm.rtm.playerId) : null;
  const upcoming1 = vm.index + 1 < vm.order.length ? host.player(vm.order[vm.index + 1]!) : null;
  const upcoming2 = vm.index + 2 < vm.order.length ? host.player(vm.order[vm.index + 2]!) : null;
  const leader = live?.leader ? host.franchise(live.leader) : undefined;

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
          <BrandLogo />
          <div className="strip-badges">
            <span className="season-pill">{vm.ruleset.label}</span>
            <span className={`badge sm ${vm.ruleset.rulesMode === 'CUSTOM' ? 'custom' : ''}`}>
              {vm.ruleset.rulesMode === 'CUSTOM' ? 'CUSTOM RULES' : `${vm.ruleset.format ?? 'MEGA'} AUCTION`}
            </span>
            {host.roomCode && <span className="badge sm room-pill">ROOM {host.roomCode}</span>}
            {!host.connected && <span className="badge sm warn">RECONNECTING…</span>}
          </div>
        </div>
        <div className="strip-c" aria-live="polite">
          <div className="lot-meter">
            <span className={`live-pill ${vm.phase === 'PAUSED' ? 'paused' : vm.phase === 'RTM' ? 'rtm' : ''}`}>
              <i />
              {vm.phase === 'PAUSED' ? 'PAUSED' : vm.phase === 'RTM' ? 'RTM' : 'LIVE'}
            </span>
            <span className="lot-count">LOT <b>{Math.min(lotNo, vm.order.length)}</b> / {vm.order.length}</span>
            {player?.set && <span className="set-pill">{player.set}</span>}
            {vm.acceleratedStarted && <span className="set-pill accel">Accelerated</span>}
          </div>
        </div>
        <div className="strip-r">
          {host.mode === 'SOLO' && (
            <button className={`top-btn coach ${showHint ? 'active' : ''}`} onClick={() => setShowHint((h) => !h)} aria-pressed={showHint}>
              <IconCoach /><span>{showHint ? 'Coach On' : 'Coach'}</span>
            </button>
          )}
          {host.isOwner && (vm.phase === 'PAUSED' ? (
            <button className="top-btn resume" onClick={() => host.resume()}>
              <IconPlay /><span>Resume</span>
            </button>
          ) : (
            <button className="top-btn pause" onClick={() => host.pause()}>
              <IconPause /><span>Pause</span>
            </button>
          ))}
          <button className={`top-btn voice ${voiceOn ? 'active' : 'muted-btn'}`} onClick={() => setVoiceOn((v) => !v)} aria-pressed={voiceOn} title={voiceOn ? 'Mute Voice' : 'Enable Voice'}>
            <IconMic off={!voiceOn} /><span>{voiceOn ? 'Voice On' : 'Voice Off'}</span>
          </button>
          <button className={`top-btn sound ${sound ? 'active' : 'muted-btn'}`} onClick={() => setSound(!sound)} aria-pressed={sound} title={sound ? 'Mute Sound' : 'Enable Sound'}>
            <IconSound off={!sound} /><span>{sound ? 'Sound On' : 'Muted'}</span>
          </button>
          <button className="top-btn leave" onClick={onExit} title="Leave Auction">
            <IconExit /><span>Leave</span>
          </button>
          {host.mode === 'MULTIPLAYER' && (
            <>
              <button
                className={`top-btn chat-btn ${chatOpen ? 'active' : ''}`}
                onClick={() => setChatOpen((o) => !o)}
                aria-pressed={chatOpen}
                title="Room Chat"
              >
                <IconChat />
                <span>Chat</span>
                {unreadChat > 0 && <em className="chat-badge">{unreadChat > 99 ? '99+' : unreadChat}</em>}
              </button>
              <button
                type="button"
                className="header-chat-peek"
                onClick={() => setChatOpen((o) => !o)}
                title={latestChat ? `${latestChat.displayName}: ${latestChat.text}` : 'Live Room Chat'}
              >
                <IconChat />
                {latestChat ? (
                  <>
                    {latestFranchise && <em style={{ background: latestFranchise.color }}>{latestFranchise.short}</em>}
                    <b>{latestChat.displayName}:</b>
                    <span>{latestChat.text}</span>
                  </>
                ) : (
                  <span className="muted">No messages yet</span>
                )}
              </button>
            </>
          )}
        </div>
      </header>

      <nav className="mob-tabs" aria-label="Auction views">
        <button type="button" className={mobileTab === 'LIVE' ? 'on' : ''} onClick={() => setMobileTab('LIVE')}>
          {vm.phase === 'LIVE' && mobileTab !== 'LIVE' && <i className="mob-live-dot" aria-hidden="true" />}
          Live Stage
        </button>
        <button type="button" className={mobileTab === 'TEAMS' ? 'on' : ''} onClick={() => setMobileTab('TEAMS')}>
          Teams ({vm.franchises.length})
        </button>
        <button type="button" className={mobileTab === 'SQUAD' ? 'on' : ''} onClick={() => setMobileTab('SQUAD')}>
          {inspected.short} ({inspected.squad.length})
        </button>
        <button type="button" className={mobileTab === 'QUEUE' ? 'on' : ''} onClick={() => setMobileTab('QUEUE')}>
          Queue &amp; Feed
        </button>
      </nav>

      <div className="bc-layout" data-mob={mobileTab}>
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
              const isPassed = Boolean(vm.live?.passedIds?.includes(f.id));
              const isInactiveSeat = host.mode === 'MULTIPLAYER' && host.aiFill === false && !f.human;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => { setInspectFranchiseId(f.id); setMobileTab('SQUAD'); }}
                  className={`bc-team-row ${leading ? 'leading' : ''} ${isMine ? 'mine' : ''} ${isInspected ? 'inspected' : ''} ${isPassed ? 'passed' : ''} ${isInactiveSeat ? 'inactive-seat' : ''}`}
                  style={{ ['--tc' as string]: f.color, ['--ac' as string]: f.accent }}
                >
                  <div className="bc-team-id">
                    {f.logo && <img src={f.logo} alt="" className="desk-logo" />}
                    <div>
                      <div className="bc-team-top">
                        <strong>{f.short}</strong>
                        {isMine && <em className="tag-you">YOU</em>}
                        {leading && <em className="tag-lead">LEADING</em>}
                        {isPassed && !leading && <em className="tag-pass">PASS</em>}
                        {isInactiveSeat && !leading && <em className="tag-off">NO AI</em>}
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

        {/* CENTER: Compact Top-Aligned Stage + Auction Queue + Broadcast Lower-Third */}
        <section className="bc-center">
          <div className="stage" aria-label="Auction stage">
            <div
              className={`led ${leader ? 'has-leader' : ''}`}
              style={{ ['--tc' as string]: leader?.color ?? '#1e3a8a', ['--ac' as string]: leader?.accent ?? '#fbbf24' }}
            >
              {leader?.logo && <img src={leader.logo} alt="" className="card-watermark led-wm" aria-hidden="true" />}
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
                      <span className="chip">{player.capped ? 'Capped' : 'Uncapped'}</span>
                      {player.set && <span className="chip">{player.set}</span>}
                      {player.formerFranchiseId && vm.ruleset.rtm?.enabled && (
                        <span className="chip rtm-chip">RTM: {host.franchise(player.formerFranchiseId)?.short}</span>
                      )}
                    </div>
                    <div className="pname-row">
                      <h2 className="pname">{player.name}</h2>
                      <CountryFlag nation={player.nation} size={26} />
                      {player.overseas && <OverseasBadge size={14} />}
                    </div>
                    <PlayerStatsStrip player={player} />
                    <dl className="prices">
                      <div><dt>Base</dt><dd>{formatLakh(live.basePrice)}</dd></div>
                      <div className={`current ${leader ? 'has' : ''}`} key={flash}>
                        <dt>{leader ? 'Current bid' : 'Opening'}</dt>
                        <dd aria-live="polite">{formatLakh(live.bid ?? live.basePrice)}</dd>
                      </div>
                    </dl>
                    {aiHint && (
                      <p className="coach-line">
                        Coach cap: <b>{formatLakh(aiHint.maxValuation)}</b> · {aiHint.explanation}
                      </p>
                    )}
                  </div>
                  <div className="led-right">
                    <Countdown
                      deadline={live.deadline}
                      total={vm.ruleset.timer.openMs}
                      paused={vm.phase === 'PAUSED' || introHold}
                      pausedText={vm.phase === 'PAUSED' ? 'II' : undefined}
                      getNow={() => host.now?.() ?? Date.now()}
                      onSecond={handleGoingOnce}
                    />
                    {introHold ? (
                      <div className="led-bidder-badge open">ANNOUNCING…</div>
                    ) : leader ? (
                      <div className="led-bidder-badge" title={`Current highest bidder: ${leader.name}`}>
                        {leader.logo && <img src={leader.logo} alt={leader.name} className="led-bidder-logo" />}
                        <span>{leader.short}{youLead ? ' · YOU' : ''}</span>
                      </div>
                    ) : (
                      <div className="led-bidder-badge open">OPEN LOT</div>
                    )}
                  </div>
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

              {moment && <LotCelebration moment={moment} />}
            </div>
          </div>

          {/* AUCTION QUEUE BETWEEN MAIN TAB AND LOWER TABS */}
          <AuctionQueueStrip host={host} vm={vm} />

          {/* LIVE BROADCAST LOWER-THIRD: Broadcast Feed | Up Next | Franchise-Themed Bid Console */}
          <div className="bc-lower">
            <div className="bc-feed" aria-label={sideTab === 'CHAT' ? 'Live room chat' : 'Live broadcast feed'}>
              <div className="bc-feed-head">
                <span>{sideTab === 'CHAT' ? 'Live Chat' : 'Broadcast Feed'}</span>
                {host.mode === 'MULTIPLAYER' && (
                  <div className="ticker-tabs inline">
                    <button className={sideTab === 'CHAT' ? 'on' : ''} onClick={() => setSideTab('CHAT')}>Chat ({host.chat.length})</button>
                    <button className={sideTab === 'FEED' ? 'on' : ''} onClick={() => setSideTab('FEED')}>Feed</button>
                  </div>
                )}
              </div>
              {sideTab === 'FEED' ? <Ticker host={host} vm={vm} /> : <ChatPanel host={host} />}
            </div>

            <div className="bc-upnext" aria-label="Upcoming players">
              <div className="upnext-label">UP NEXT</div>
              {upcoming1 ? (
                <div className="upnext-list">
                  {[upcoming1, upcoming2].filter((u): u is Player => Boolean(u)).map((up, idx) => (
                    <div key={up.id} className={`upnext-card ${idx === 1 ? 'second' : ''}`}>
                      <div className="upnext-thumb">
                        <Portrait player={up} />
                      </div>
                      <div className="upnext-info">
                        <div className="upnext-name-row">
                          <strong>{up.name}</strong>
                          <CountryFlag nation={up.nation} size={15} />
                          {up.overseas && <OverseasBadge size={10} />}
                        </div>
                        <span>
                          {roleLabel(up.role)} · <em>{formatLakh(up.basePrice)}</em>
                          {up.set ? ` · ${up.set}` : ''}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="upnext-empty">
                  {vm.ruleset.accelerated?.enabled && !vm.acceleratedStarted
                    ? 'Accelerated round next'
                    : 'Final lot on stage'}
                </div>
              )}
            </div>

            <div
              className={`bc-bidbox ${me ? 'themed' : ''}`}
              style={me ? { ['--tc' as string]: me.color, ['--ac' as string]: me.accent } : undefined}
            >
              {me?.logo && <img src={me.logo} alt="" className="card-watermark bid-wm" aria-hidden="true" />}
              {me ? (
                <div className="bidbox-content">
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
                  <div className="bid-btn-stack">
                    <div className="bid-sec-row">
                      <button
                        className={`autowin-btn ${autoWinActive ? 'on' : ''}`}
                        disabled={
                          introHold || vm.phase !== 'LIVE' || !vm.live || Boolean(vm.live.passedIds?.includes(me.id))
                          || (!autoWinActive && block !== null && block !== 'ALREADY_LEADING')
                        }
                        aria-pressed={autoWinActive}
                        onClick={() => {
                          if (!live) return;
                          if (autoWinActive) {
                            setAutoWinPlayerId(null);
                          } else {
                            setAutoWinPlayerId(live.playerId);
                          }
                        }}
                        title="Keep bidding automatically until you win this player (or purse/slots run out)"
                      >
                        {autoWinActive ? 'Auto-Win ON' : 'Must Win'}
                      </button>
                      <button
                        className="pass-btn"
                        disabled={introHold || vm.phase !== 'LIVE' || !vm.live || youLead || Boolean(vm.live.passedIds?.includes(me.id))}
                        onClick={() => { setAutoWinPlayerId(null); host.passLot(); }}
                        title={host.mode === 'SOLO' ? 'Skip this player and let AI finish the lot (P)' : 'Pass on bidding for this player (P)'}
                      >
                        {vm.live?.passedIds?.includes(me.id)
                          ? 'Passed'
                          : host.mode === 'SOLO'
                            ? <>Skip <kbd>P</kbd></>
                            : <>Pass <kbd>P</kbd></>}
                      </button>
                    </div>
                    <button
                      className="bid"
                      disabled={introHold || block !== null || autoWinActive}
                      onClick={() => void host.humanBid()}
                      style={{ ['--tc' as string]: me.color }}
                    >
                      {autoWinActive
                        ? (youLead ? 'Auto-Win Leading' : `Auto-Bidding ${min !== null ? formatLakh(min) : ''}`)
                        : (block === null && min !== null ? <>Bid {formatLakh(min)} <kbd>B</kbd></> : REASONS[block ?? 'NOT_LIVE'])}
                    </button>
                  </div>
                </div>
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

      {host.mode === 'MULTIPLAYER' && chatOpen && (
        <div className="chat-drawer-backdrop" role="presentation" onClick={() => setChatOpen(false)}>
          <section
            className="chat-drawer"
            role="dialog"
            aria-label="Live Room Chat"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="chat-drawer-head">
              <strong>Live Room Chat ({host.chat.length})</strong>
              <button type="button" className="ghost sm-btn" onClick={() => setChatOpen(false)}>Close</button>
            </div>
            <ChatPanel host={host} full />
          </section>
        </div>
      )}
    </main>
  );
}

const CONFETTI_PIECES = Array.from({ length: 22 }, (_, i) => i);

function LotCelebration({ moment }: { moment: Moment }) {
  const isSold = moment.kind !== 'UNSOLD';
  const tc = moment.team?.color ?? '#475569';
  const ac = moment.team?.accent ?? '#ffcf70';

  return (
    <div
      key={moment.key}
      className={`celebrate ${moment.kind.toLowerCase()}`}
      style={{ ['--tc' as string]: tc, ['--ac' as string]: ac }}
      role="status"
    >
      {isSold && (
        <div className="confetti-layer" aria-hidden="true">
          {CONFETTI_PIECES.map((i) => (
            <i
              key={i}
              style={{
                ['--i' as string]: i,
                left: `${((i * 19) % 94) + 3}%`,
                animationDelay: `${(i % 6) * 0.06}s`,
              }}
            />
          ))}
        </div>
      )}

      <div className="celebrate-card">
        <div className="celebrate-left">
          {isSold && moment.team ? (
            <div className="crest-halo">
              {moment.team.logo ? (
                <img src={moment.team.logo} alt={moment.team.name} className="celebrate-logo" />
              ) : (
                <span className="celebrate-code">{moment.team.short}</span>
              )}
            </div>
          ) : null}
          <div className="celebrate-portrait">
            <Portrait player={moment.player} shirt={tc} />
          </div>
        </div>

        <div className="celebrate-body">
          <div className="celebrate-kicker">
            {moment.kind === 'RTM'
              ? `RIGHT TO MATCH · ${moment.team?.name.toUpperCase()}`
              : isSold
                ? `OFFICIAL SIGNING · ${moment.team?.name.toUpperCase()}`
                : 'LOT CLOSED · RETURNED TO POOL'}
          </div>
          <h3 className="celebrate-player">{moment.player.name}</h3>
          <p className="celebrate-meta">
            {roleLabel(moment.player.role)} · {moment.player.overseas ? moment.player.nation : 'India'}
          </p>

          {isSold && moment.price !== undefined && moment.team ? (
            <div className="celebrate-deal">
              <span className="celebrate-team-pill">
                {moment.team.logo && <img src={moment.team.logo} alt="" className="team-logo sm" />}
                {moment.team.name}
              </span>
              <strong className="celebrate-price">{formatLakh(moment.price)}</strong>
            </div>
          ) : (
            <div className="celebrate-deal unsold">
              <span>No accepted bids before hammer</span>
            </div>
          )}
        </div>

        <div className="celebrate-stamp-col">
          <div className="gavel-wrap" aria-hidden="true">
            <svg className="gavel-svg" viewBox="0 0 120 90">
              <g className="gavel-arm">
                <rect x="46" y="10" width="38" height="20" rx="4" fill="#d4a04a" stroke="#fff3c4" strokeWidth="2" />
                <rect x="41" y="12" width="7" height="16" rx="2" fill="#9a6922" />
                <rect x="82" y="12" width="7" height="16" rx="2" fill="#9a6922" />
                <rect x="61" y="29" width="8" height="48" rx="3" fill="#b87c32" />
              </g>
              <ellipse cx="32" cy="78" rx="26" ry="6" fill="rgba(255,207,112,.36)" />
            </svg>
          </div>
          <span className="stamp">{moment.kind === 'RTM' ? 'RTM SOLD' : moment.kind}</span>
        </div>
      </div>
    </div>
  );
}

function ratingGradeColor(rating: number): string {
  if (rating >= 85) return '#059669'; // Elite green
  if (rating >= 75) return '#2563eb'; // Star blue
  if (rating >= 65) return '#d97706'; // Solid amber
  return '#64748b';                   // Prospect slate
}

function PlayerStatsStrip({ player }: { player: Player }) {
  const s = player.stats;
  const rColor = ratingGradeColor(player.rating);

  if (!s) {
    return (
      <div className="pstats" aria-label="Latest player statistics">
        <span className="pstats-badge">DEBUTANT</span>
        <div className="pstats-grid">
          <div><small>IPL Matches</small><b>0</b></div>
          <div><small>Status</small><b>Uncapped Prospect</b></div>
          <div><small>Rating</small><b className="rating-val" style={{ color: rColor }}>{player.rating}</b></div>
        </div>
      </div>
    );
  }
  const tag = s.season ? `IPL ${s.season}` : 'CAREER';
  const items: { k: string; v: string; color?: string }[] = [];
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
  items.push({ k: 'Rating', v: String(player.rating), color: rColor });

  return (
    <div className="pstats" aria-label="Latest player statistics">
      <span className="pstats-badge">{tag}</span>
      <div className="pstats-grid">
        {items.map((it) => (
          <div key={it.k}>
            <small>{it.k}</small>
            <b className={it.color ? 'rating-val' : undefined} style={it.color ? { color: it.color } : undefined}>{it.v}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function AuctionQueueStrip({ host, vm }: { host: AuctionHost; vm: AuctionViewModel }) {
  const start = Math.max(0, vm.index + 1);
  const upcoming = vm.order.slice(start, start + 24);
  const remaining = Math.max(0, vm.order.length - start);

  return (
    <section className="bc-queue" aria-label="Auction lot queue">
      <div className="queue-head">
        <span>Auction Queue · {remaining} lots remaining</span>
        {vm.unsoldIds.length > 0 && <small>{vm.unsoldIds.length} unsold in pool</small>}
      </div>
      {upcoming.length === 0 ? (
        <div className="queue-empty">
          {vm.ruleset.accelerated?.enabled && !vm.acceleratedStarted
            ? 'Main sets finishing — Accelerated Recall round next'
            : 'Final lot currently on stage'}
        </div>
      ) : (
        <div className="queue-track">
          {upcoming.map((pid, idx) => {
            const p = host.player(pid);
            const lotNum = start + idx + 1;
            return (
              <article key={pid} className={`queue-card ${idx === 0 ? 'next' : ''}`}>
                <div className="queue-thumb">
                  <Portrait player={p} />
                </div>
                <div className="queue-body">
                  <div className="queue-top">
                    <span className="queue-lot">#{lotNum}</span>
                    <span className="queue-role">{p.role}</span>
                    <CountryFlag nation={p.nation} size={14} />
                    {p.overseas && <OverseasBadge size={10} />}
                  </div>
                  <strong className="queue-name">{p.name}</strong>
                  <div className="queue-meta">
                    <span>{formatLakh(p.basePrice)}</span>
                    <small>{p.set ?? (p.capped ? 'Capped' : 'Uncapped')}</small>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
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
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL');
  const groups = useMemo(
    () => (['BAT', 'WK', 'AR', 'BOWL'] as Role[]).map((r) => ({
      r,
      items: franchise.squad.filter((s) => host.player(s.playerId).role === r),
    })),
    [franchise.squad, host],
  );
  const filtered = useMemo(() => {
    const base = roleFilter === 'ALL'
      ? franchise.squad
      : franchise.squad.filter((s) => host.player(s.playerId).role === roleFilter);
    return [...base].reverse();
  }, [franchise.squad, host, roleFilter]);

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

      <div className="role-pills" role="group" aria-label="Filter squad by role">
        <button
          type="button"
          className={`role-pill ${roleFilter === 'ALL' ? 'on' : ''}`}
          onClick={() => setRoleFilter('ALL')}
        >
          <span>ALL</span><b>{franchise.squad.length}</b>
        </button>
        {groups.map((g) => (
          <button
            key={g.r}
            type="button"
            className={`role-pill role-${g.r.toLowerCase()} ${roleFilter === g.r ? 'on' : ''}`}
            onClick={() => setRoleFilter((cur) => (cur === g.r ? 'ALL' : g.r))}
          >
            <span>{g.r}</span><b>{g.items.length}</b>
          </button>
        ))}
      </div>

      {rep.welfareExcessTotal > 0 && (
        <p className="drawer-sum">Welfare-fund excess: {formatLakh(rep.welfareExcessTotal)}</p>
      )}

      <div className="squad-scroll">
        {roleFilter === 'ALL' ? (
          groups.map((g) => (
            <section key={g.r} className="sq-group">
              <h4>{roleLabel(g.r)} ({g.items.length})</h4>
              {g.items.length === 0 ? (
                <p className="muted empty-role">None yet</p>
              ) : (
                <ul className="squad-cards">
                  {[...g.items].reverse().map((s) => {
                    const p = host.player(s.playerId);
                    const acq = s.acquisitionType === 'RETENTION' ? 'RET' : s.acquisitionType === 'RTM' ? 'RTM' : 'BUY';
                    return (
                      <li key={s.playerId} className="sq-card">
                        <div className="sq-thumb">
                          <Portrait player={p} shirt={franchise.color} />
                        </div>
                        <div className="sq-info">
                          <div className="sq-name-row">
                            <strong>{p.name}</strong>
                            <CountryFlag nation={p.nation} size={13} />
                          </div>
                          <div className="sq-tags">
                            <span className={`sq-role role-${p.role.toLowerCase()}`}>{p.role}</span>
                            <span className={`sq-acq ${acq.toLowerCase()}`}>{acq}</span>
                            {p.overseas && <span className="sq-os">OS</span>}
                          </div>
                        </div>
                        <b className="sq-price">{formatLakh(s.price)}</b>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))
        ) : filtered.length === 0 ? (
          <div className="squad-empty">
            {`No ${roleLabel(roleFilter)}s signed yet`}
          </div>
        ) : (
          <ul className="squad-cards">
            {filtered.map((s) => {
              const p = host.player(s.playerId);
              const acq = s.acquisitionType === 'RETENTION' ? 'RET' : s.acquisitionType === 'RTM' ? 'RTM' : 'BUY';
              return (
                <li key={s.playerId} className="sq-card">
                  <div className="sq-thumb">
                    <Portrait player={p} shirt={franchise.color} />
                  </div>
                  <div className="sq-info">
                    <div className="sq-name-row">
                      <strong>{p.name}</strong>
                      <CountryFlag nation={p.nation} size={13} />
                    </div>
                    <div className="sq-tags">
                      <span className={`sq-role role-${p.role.toLowerCase()}`}>{p.role}</span>
                      <span className={`sq-acq ${acq.toLowerCase()}`}>{acq}</span>
                      {p.overseas && <span className="sq-os">OS</span>}
                    </div>
                  </div>
                  <b className="sq-price">{formatLakh(s.price)}</b>
                </li>
              );
            })}
          </ul>
        )}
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
      <Countdown
        deadline={rtm.deadline}
        total={vm.ruleset.rtm?.decisionMs ?? 9000}
        paused={vm.phase === 'PAUSED'}
        getNow={() => host.now?.() ?? Date.now()}
      />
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
  const [startPromptOpen, setStartPromptOpen] = useState(false);
  const [startError, setStartError] = useState('');
  const me = host.participants.find((p) => p.clientId === host.clientId);
  const taken = new Map(host.participants.filter((p) => p.franchiseId).map((p) => [p.franchiseId!, p]));
  const requests = host.joinRequests ?? [];
  const openSeats = vm.franchises.length - taken.size;
  const inviteUrl = host.inviteToken
    ? `${window.location.origin}/?room=${host.roomCode}&token=${host.inviteToken}`
    : `${window.location.origin}/?room=${host.roomCode}`;

  const handleConfirmStart = (fillWithBots: boolean) => {
    if (!fillWithBots && taken.size < 2) {
      setStartError('At least 2 joined teams are required to start without AI bots. Either wait for another manager or fill open teams with AI bots.');
      return;
    }
    setStartError('');
    setStartPromptOpen(false);
    host.start({ aiFill: fillWithBots });
  };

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
            {vm.ruleset.rulesMode === 'CUSTOM' ? 'CUSTOM RULES' : `${vm.ruleset.format ?? 'MEGA'} AUCTION`}
          </span>
          <span>{vm.ruleset.label}</span>
          <span>Purse {formatLakh(vm.ruleset.purse)}</span>
          <span>Squad {vm.ruleset.squadMin}–{vm.ruleset.squadMax}</span>
          <span>Max OS {vm.ruleset.overseasMax}</span>
          <span>{vm.ruleset.rtm?.enabled ? `RTM: ${vm.ruleset.rtm.mode}` : 'No RTM'}</span>
        </div>

        {vm.ruleset.customOverrides && vm.ruleset.customOverrides.length > 0 && (
          <div className="override-box">
            <strong>Custom Rules:</strong>{' '}
            {vm.ruleset.customOverrides.map((o) => `${o.label}: ${String(o.defaultValue)} → ${String(o.customValue)}`).join(' · ')}
          </div>
        )}

        {host.isOwner && requests.length > 0 && (
          <section className="join-req-box" aria-label="Pending join requests">
            <div className="join-req-head">
              <h2>Pending Join Requests ({requests.length})</h2>
              <span className="muted">Accept or decline players waiting to enter this private room</span>
            </div>
            <ul className="part-list">
              {requests.map((req) => (
                <li key={req.clientId} className="join-req-row">
                  <div>
                    <strong>{req.displayName}</strong>
                    <span className="muted"> · Wants to join as {req.asSpectator ? 'Spectator' : 'Manager'}</span>
                  </div>
                  <div className="part-btns">
                    <button className="cta sm-cta accept-btn" onClick={() => host.respondJoinRequest?.(req.clientId, true)}>
                      Accept
                    </button>
                    <button className="ghost sm-btn remove-btn" onClick={() => host.respondJoinRequest?.(req.clientId, false)}>
                      Decline
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="lobby-grid">
          <section>
            <h2>Select Franchise (or Spectate)</h2>
            <div className="picker-grid">
              {vm.franchises.map((f) => {
                const holder = taken.get(f.id);
                const isMine = me?.franchiseId === f.id;
                const locked = Boolean(holder && holder.clientId !== host.clientId);
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={locked}
                    className={`pick ${isMine ? 'on' : ''}`}
                    style={{ ['--tc' as string]: f.color }}
                    onClick={() => host.selectFranchise?.(f.id)}
                  >
                    <span className="pick-head">
                      {f.logo && <img src={f.logo} alt="" className="team-logo" />}
                      <span className="pick-code">{f.short}</span>
                    </span>
                    <span className="pick-name">{f.name}</span>
                    <span className="pick-holder">{holder ? holder.displayName : 'Open Seat'}</span>
                  </button>
                );
              })}
              <button
                type="button"
                className={`pick spectate-pick ${me && !me.franchiseId ? 'on' : ''}`}
                style={{ ['--tc' as string]: '#475569' }}
                onClick={() => host.selectFranchise?.(null)}
              >
                <span className="pick-head">
                  <span className="pick-code">SPEC</span>
                </span>
                <span className="pick-name">Spectate Only (No Team)</span>
                <span className="pick-holder">{host.isOwner ? 'Host & Watch' : 'Watch Only'}</span>
              </button>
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
                      {' '}· {p.role === 'OWNER' ? 'HOST' : p.role}{' '}
                      {p.franchiseId ? `(${host.franchise(p.franchiseId)?.short})` : '(Spectating)'}
                      {!p.connected ? ' · Offline' : ''}
                    </span>
                  </div>
                  <div className="part-btns">
                    {p.franchiseId && <span className={`badge sm ${p.ready ? 'good' : ''}`}>{p.ready ? 'READY' : 'WAITING'}</span>}
                    {host.isOwner && p.clientId !== host.clientId && (
                      <>
                        <button className="ghost sm-btn" onClick={() => host.moderate?.(p.clientId, p.muted ? 'UNMUTE' : 'MUTE')}>
                          {p.muted ? 'Unmute' : 'Mute'}
                        </button>
                        <button className="ghost sm-btn remove-btn" onClick={() => host.moderate?.(p.clientId, 'KICK')}>
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="lobby-cta-row">
              {me && me.franchiseId && (
                <button className="ghost" onClick={() => host.setReady?.(!me.ready)}>
                  {me.ready ? 'Cancel Ready' : 'Mark Ready'}
                </button>
              )}
              {host.isOwner && (
                <button className="cta" onClick={() => { setStartError(''); setStartPromptOpen(true); }}>
                  Start Auction
                </button>
              )}
            </div>

            {host.lastRejection && (
              <p className="error-msg" style={{ marginTop: 10 }}>
                {host.lastRejection.reason === 'NEED_TWO_TEAMS_WITHOUT_AI'
                  ? 'Need at least 2 human teams to start without AI bots.'
                  : host.lastRejection.reason}
              </p>
            )}

            {host.isOwner && startPromptOpen && (
              <div className="start-choice-box" role="dialog" aria-label="Choose how to handle empty teams">
                <h3>Ready to Start Auction?</h3>
                <p className="muted">
                  <b>{taken.size}</b> {taken.size === 1 ? 'team has' : 'teams have'} a human manager and{' '}
                  <b>{openSeats}</b> {openSeats === 1 ? 'team is' : 'teams are'} unassigned. Choose how to run empty teams:
                </p>
                {startError && <p className="error-msg">{startError}</p>}
                <div className="start-choice-btns">
                  <button type="button" className="cta sm-cta" onClick={() => handleConfirmStart(true)}>
                    Fill {openSeats} Empty Teams with AI Bots
                  </button>
                  <button type="button" className="ghost start-joined-btn" onClick={() => handleConfirmStart(false)}>
                    Play with Joined Players Only
                  </button>
                  <button type="button" className="ghost sm-btn" onClick={() => setStartPromptOpen(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="lobby-chat-card">
              <h2>Lobby Chat ({host.chat.length})</h2>
              <ChatPanel host={host} full />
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
  pausedText,
  getNow = () => Date.now(),
  onSecond,
}: {
  deadline: number;
  total: number;
  paused: boolean;
  pausedText?: string;
  getNow?: () => number;
  onSecond?: (secs: number) => void;
}) {
  const [now, setNow] = useState(() => getNow());
  useEffect(() => {
    setNow(getNow());
    if (paused) return;
    let r = 0;
    const f = () => { setNow(getNow()); r = requestAnimationFrame(f); };
    r = requestAnimationFrame(f);
    return () => cancelAnimationFrame(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, deadline]);
  const left = paused ? total : Math.max(0, deadline - now);
  const frac = Math.min(1, left / Math.max(1, total));
  const secs = Math.ceil(left / 1000);
  useEffect(() => {
    if (!paused) onSecond?.(secs);
  }, [secs, paused]); // eslint-disable-line react-hooks/exhaustive-deps

  const C = 2 * Math.PI * 44;
  return (
    <div className={`clock ${!paused && secs <= 3 ? 'urgent' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="44" className="track" />
        <circle cx="50" cy="50" r="44" className="arc" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
      </svg>
      <span>{paused && pausedText ? pausedText : secs}</span>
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

function eventFranchise(e: AuctionEvent, host: AuctionHost): Franchise | undefined {
  const raw = e.payload.franchiseId
    ?? e.payload.formerFranchiseId
    ?? e.payload.provisionalWinnerId
    ?? e.payload.winnerId;
  return raw ? host.franchise(String(raw)) : undefined;
}

function Ticker({ host, vm }: { host: AuctionHost; vm: AuctionViewModel }) {
  const rows = vm.events
    .slice(-30)
    .map((e) => ({
      e,
      t: describe(e, host),
      team: eventFranchise(e, host),
    }))
    .filter((r) => r.t)
    .slice(-5)
    .reverse();
  return (
    <ol className="feed-list">
      {rows.map(({ e, t, team }) => (
        <li key={e.sequence} className={e.type.toLowerCase()}>
          {team?.logo ? (
            <img src={team.logo} alt="" className="feed-logo" />
          ) : team ? (
            <span className="feed-code" style={{ background: team.color }}>{team.short}</span>
          ) : null}
          <span className="feed-text">{t}</span>
        </li>
      ))}
    </ol>
  );
}

function ChatPanel({ host, full = false }: { host: AuctionHost; full?: boolean }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const logRef = useRef<HTMLOListElement>(null);
  const me = host.participants.find((p) => p.clientId === host.clientId);
  const isMuted = Boolean(me?.muted);
  const messages = host.chat.slice(-60);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || isMuted || sending || !host.sendChat) return;
    setSending(true);
    setSendError('');
    try {
      const res = await host.sendChat(trimmed);
      if (res && !res.ok) {
        setSendError(
          res.error === 'MUTED'
            ? 'You are muted by the host.'
            : res.error === 'RATE_LIMITED'
              ? 'Sending too fast — wait a moment.'
              : res.error || 'Message could not be sent.'
        );
      } else {
        setText('');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className={`chat-panel ${full ? 'full' : ''}`}>
      <ol ref={logRef} className="chat-log">
        {messages.length === 0 ? (
          <li className="chat-empty">No messages yet — say hello!</li>
        ) : (
          messages.map((m) => {
            const fr = m.franchiseId ? host.franchise(m.franchiseId) : undefined;
            const isMine = m.clientId === host.clientId;
            return (
              <li key={m.id} className={`chat-msg ${isMine ? 'mine' : ''}`}>
                {fr && (
                  <span className="chat-team" style={{ background: fr.color }}>
                    {fr.short}
                  </span>
                )}
                <b>{m.displayName}:</b>
                <span className="chat-text">{m.text}</span>
              </li>
            );
          })
        )}
      </ol>
      {isMuted && <p className="chat-muted-note">You have been muted by the host.</p>}
      {!isMuted && sendError && <p className="chat-muted-note">{sendError}</p>}
      <form className="chat-form" onSubmit={(e) => void handleSend(e)}>
        <input
          value={text}
          onChange={(e) => { setText(e.target.value); if (sendError) setSendError(''); }}
          placeholder={isMuted ? 'Muted by host' : 'Type a message…'}
          disabled={isMuted}
          maxLength={200}
        />
        <button type="submit" className="cta sm-cta chat-send-btn" disabled={isMuted || sending || !text.trim()}>
          {sending ? '…' : 'Send'}
        </button>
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
        <p className="kicker">Hammer Down · Final Standings</p>
        <h1 className="title sm">Auction Complete</h1>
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
