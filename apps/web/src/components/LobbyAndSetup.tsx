import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import {
  IPL_FRANCHISES,
  SEASON_CATALOGUE,
  TIMER_PROFILES,
  findCatalogueEntry,
  formatLakh,
  type AiDifficulty,
  type CustomRulesetInput,
} from '@cricket/engine';
import { Backdrop } from '../Backdrop';
import { BrandLogo } from './Arena';
import { BroadcastSelect, type SelectOption } from './FormControls';
import { saveProfile, type UserProfile } from '../storage';
import type { SoloConfig } from '../host';

const DIFFICULTY_OPTIONS: SelectOption<AiDifficulty>[] = [
  { value: 'casual', label: 'Casual', hint: 'Forgiving budgets', swatch: '#10b981' },
  { value: 'competitive', label: 'Competitive', hint: 'Balanced valuation', swatch: '#2563eb' },
  { value: 'ruthless', label: 'Ruthless', hint: 'Aggressive bidding', swatch: '#dc2626' },
];

const TIMER_OPTIONS: SelectOption<'standard' | 'fast' | 'blitz'>[] = [
  { value: 'standard', label: 'Standard', hint: '12s / 8s clock', badge: '12s' },
  { value: 'fast', label: 'Fast', hint: '7s / 5s clock', badge: '7s' },
  { value: 'blitz', label: 'Blitz', hint: '4s / 3s clock', badge: '4s' },
];

const VISIBILITY_OPTIONS: SelectOption<'PRIVATE' | 'PUBLIC'>[] = [
  { value: 'PRIVATE', label: 'Private Room', hint: 'Code or invite link', swatch: '#f59e0b' },
  { value: 'PUBLIC', label: 'Public Room', hint: 'Listed in browser', swatch: '#10b981' },
];

export type NavTab = 'HOME' | 'SOLO' | 'CREATE' | 'PUBLIC' | 'CAREER';

interface PublicRoomItem {
  roomId: string;
  code: string;
  title: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  seasonTitle: string;
  format: string;
  rulesMode: string;
  verification: string;
  status: string;
  occupiedSeats: number;
  totalSeats: number;
  onlineCount?: number;
  spectatorsCount: number;
  spectatorsAllowed: boolean;
  aiDifficulty: AiDifficulty;
}

export function TopNav({ tab, setTab }: { tab: NavTab; setTab: (t: NavTab) => void }) {
  const items: { id: NavTab; label: string }[] = [
    { id: 'HOME', label: 'Home' },
    { id: 'SOLO', label: 'Solo Auction' },
    { id: 'CREATE', label: 'Create Room' },
    { id: 'PUBLIC', label: 'Join Rooms' },
    { id: 'CAREER', label: 'Career & Settings' },
  ];
  return (
    <nav className="topnav" aria-label="Main navigation">
      <BrandLogo />
      <div className="nav-links">
        {items.map((it) => (
          <button
            key={it.id}
            className={`nav-btn ${tab === it.id ? 'on' : ''}`}
            onClick={() => setTab(it.id)}
          >
            {it.label}
          </button>
        ))}
      </div>
    </nav>
  );
}

export function HomeView({ setTab, onQuickSolo }: { setTab: (t: NavTab) => void; onQuickSolo: () => void }) {
  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <TopNav tab="HOME" setTab={setTab} />
        <section className="hero-block">
          <div className="hero-copy">
            <p className="kicker">Live Cricket Auction · Solo &amp; Multiplayer</p>
            <h1 className="title">Gavel Night</h1>
            <p className="lede">
              Lead your IPL franchise into the auction room against smart AI rivals or play live with friends in public and private rooms.
              Retentions, Raise-and-Match RTM, accelerated rounds, and live broadcast bidding.
            </p>
            <div className="hero-ctas">
              <button className="cta" onClick={onQuickSolo}>Play Solo Auction</button>
              <button className="ghost lg-ghost" onClick={() => setTab('CREATE')}>Create Multiplayer Room</button>
              <button className="ghost lg-ghost" onClick={() => setTab('PUBLIC')}>Join Rooms</button>
            </div>
          </div>
          <div className="hero-art">
            <img src="/hero-auction-combo.jpg" alt="Cricket auction bidding paddle, auctioneer gavel, trophy, and stadium broadcast stage" />
          </div>
        </section>

        <section className="mode-cards" aria-label="Game modes">
          <article className="mode-card" onClick={() => setTab('SOLO')}>
            <span className="badge sm">SOLO MODE</span>
            <h3>Solo Franchise</h3>
            <p>Pick Mega, Clean Slate, or Mini rules, choose AI difficulty, test retentions &amp; RTM, and review live coach insights.</p>
          </article>
          <article className="mode-card" onClick={() => setTab('CREATE')}>
            <span className="badge sm">MULTIPLAYER</span>
            <h3>Private &amp; Public Rooms</h3>
            <p>Pick your team or spectate, invite friends via room code, approve join requests, and customize room rules.</p>
          </article>
          <article className="mode-card" onClick={() => setTab('PUBLIC')}>
            <span className="badge sm">LIVE BROWSER</span>
            <h3>Join Rooms</h3>
            <p>Browse all open public &amp; private rooms or enter a room code to join immediately or request host approval.</p>
          </article>
        </section>
      </div>
    </main>
  );
}

export function SoloSetupView({
  profile,
  setTab,
  onStartSolo,
}: {
  profile: UserProfile;
  setTab: (t: NavTab) => void;
  onStartSolo: (cfg: SoloConfig) => void;
}) {
  const [seasonId, setSeasonId] = useState(SEASON_CATALOGUE[0]!.id);
  const entry = findCatalogueEntry(seasonId);
  const franchisePool = IPL_FRANCHISES;
  const retentionsSupported = Boolean(entry.ruleset.retention?.enabled);
  const [franchiseId, setFranchiseId] = useState(() =>
    franchisePool.some((f) => f.id === profile.favoriteFranchiseId) ? profile.favoriteFranchiseId : franchisePool[0]!.id
  );
  const [difficulty, setDifficulty] = useState<AiDifficulty>('competitive');
  const [timerKey, setTimerKey] = useState<'standard' | 'fast' | 'blitz'>('standard');
  const [includeRetentions, setIncludeRetentions] = useState(true);
  const [seedText, setSeedText] = useState('2025');

  useEffect(() => {
    if (!franchisePool.some((f) => f.id === franchiseId)) {
      setFranchiseId(franchisePool[0]!.id);
    }
  }, [seasonId, franchisePool, franchiseId]);

  const selectedFr = franchisePool.find((f) => f.id === franchiseId) ?? franchisePool[0]!;

  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <TopNav tab="SOLO" setTab={setTab} />
        <p className="kicker">Solo Career · 10 IPL Franchises · 9 AI Rivals</p>
        <h1 className="title sm">Solo Auction Setup</h1>

        <div className="setup-section">
          <h2>1. Choose Format &amp; Season</h2>
          <div className="season-grid">
            {SEASON_CATALOGUE.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`season-card ${c.id === seasonId ? 'on' : ''}`}
                onClick={() => setSeasonId(c.id)}
              >
                <div className="season-top">
                  <span className="badge sm">{c.ruleset.format} AUCTION</span>
                  <span className="badge sm">₹{c.ruleset.purse / 100} CR PURSE</span>
                </div>
                <strong>{c.title}</strong>
                <span>{c.subtitle}</span>
              </button>
            ))}
          </div>
          <div className="disclosure-box">
            {entry.disclosures.map((d, i) => <p key={i}>{d}</p>)}
          </div>
        </div>

        <div className="setup-panel">
          <div className="setup-controls">
            <div className="field">
              <span className="field-label">AI Difficulty</span>
              <BroadcastSelect
                ariaLabel="AI Difficulty"
                value={difficulty}
                options={DIFFICULTY_OPTIONS}
                onChange={setDifficulty}
              />
            </div>
            <div className="field">
              <span className="field-label">Auction Timer</span>
              <BroadcastSelect
                ariaLabel="Auction Timer"
                value={timerKey}
                options={TIMER_OPTIONS}
                onChange={setTimerKey}
              />
            </div>
            <label className="field">
              <span className="field-label">Player Shuffle Code</span>
              <input value={seedText} onChange={(e) => setSeedText(e.target.value)} placeholder="2025" />
            </label>
            <label className="check-field">
              <input
                type="checkbox"
                checked={retentionsSupported && includeRetentions}
                disabled={!retentionsSupported}
                onChange={(e) => setIncludeRetentions(e.target.checked)}
              />
              <span>{retentionsSupported ? 'Pre-auction Retentions' : 'Retentions (0 · Clean Slate)'}</span>
            </label>
          </div>
        </div>

        <fieldset className="picker">
          <legend>Choose your franchise</legend>
          <div className="picker-grid">
            {franchisePool.map((x) => (
              <label key={x.id} className={`pick ${x.id === franchiseId ? 'on' : ''}`} style={{ ['--tc' as string]: x.color }}>
                <input type="radio" name="solo-fr" value={x.id} checked={x.id === franchiseId} onChange={() => setFranchiseId(x.id)} />
                <span className="pick-head">
                  {x.logo && <img src={x.logo} alt="" className="team-logo" />}
                  <span className="pick-code">{x.short}</span>
                </span>
                <span className="pick-name">{x.name}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <button
          className="cta"
          style={{ ['--tc' as string]: selectedFr.color }}
          onClick={() => onStartSolo({
            franchiseId,
            seasonId,
            difficulty,
            includeRetentions: retentionsSupported && includeRetentions,
            seed: Number.parseInt(seedText, 10) || Math.floor(Math.random() * 1e6),
            customOverrides: timerKey !== 'standard' ? { timer: TIMER_PROFILES[timerKey], timerLabel: timerKey } : undefined,
          })}
        >
          Start Auction as {selectedFr.name}
        </button>
      </div>
    </main>
  );
}

export function RoomCreateView({
  profile,
  setTab,
  onJoinedRoom,
  onDirtyChange,
}: {
  profile: UserProfile;
  setTab: (t: NavTab) => void;
  onJoinedRoom: (params: { roomId: string; code: string; inviteToken?: string }) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const defaultTitle = `${profile.displayName}'s Auction`;
  const [title, setTitle] = useState(defaultTitle);
  const [visibility, setVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [seasonId, setSeasonId] = useState(SEASON_CATALOGUE[0]!.id);
  const [aiFill, setAiFill] = useState(true);
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('competitive');
  const [spectatorsAllowed, setSpectatorsAllowed] = useState(true);
  const [includeRetentions, setIncludeRetentions] = useState(true);
  const [useCustom, setUseCustom] = useState(false);
  const [ownerChoice, setOwnerChoice] = useState<string>(() =>
    IPL_FRANCHISES.some((f) => f.id === profile.favoriteFranchiseId) ? profile.favoriteFranchiseId : IPL_FRANCHISES[0]!.id
  );

  const base = findCatalogueEntry(seasonId).ruleset;
  const [purseCr, setPurseCr] = useState(Math.round(base.purse / 100));
  const [squadMin, setSquadMin] = useState(base.squadMin);
  const [squadMax, setSquadMax] = useState(base.squadMax);
  const [overseasMax, setOverseasMax] = useState(base.overseasMax);
  const [rtmEnabled, setRtmEnabled] = useState(Boolean(base.rtm?.enabled));
  const [acceleratedEnabled, setAcceleratedEnabled] = useState(Boolean(base.accelerated?.enabled));
  const [timerKey, setTimerKey] = useState<'standard' | 'fast' | 'blitz'>('standard');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPurseCr(Math.round(base.purse / 100));
    setSquadMin(base.squadMin);
    setSquadMax(base.squadMax);
    setOverseasMax(base.overseasMax);
    setRtmEnabled(Boolean(base.rtm?.enabled));
    setAcceleratedEnabled(Boolean(base.accelerated?.enabled));
  }, [seasonId, base.purse, base.squadMin, base.squadMax, base.overseasMax, base.rtm?.enabled, base.accelerated?.enabled]);

  useEffect(() => {
    onDirtyChange?.(useCustom || title.trim() !== defaultTitle);
    return () => onDirtyChange?.(false);
  }, [useCustom, title, defaultTitle, onDirtyChange]);

  async function handleCreate() {
    setBusy(true);
    setError('');
    try {
      const customOverrides: CustomRulesetInput | undefined = useCustom
        ? {
            purse: purseCr * 100,
            squadMin,
            squadMax,
            overseasMax,
            rtmEnabled,
            acceleratedEnabled,
            timer: TIMER_PROFILES[timerKey],
            timerLabel: timerKey,
          }
        : undefined;

      const ownerAsSpectator = ownerChoice === '__SPECTATE__';
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          visibility,
          seasonId,
          aiFill,
          aiDifficulty,
          spectatorsAllowed,
          includeRetentions: Boolean(base.retention?.enabled) && includeRetentions,
          customOverrides,
          displayName: profile.displayName,
          clientId: profile.clientId,
          preferredFranchiseId: ownerAsSpectator ? undefined : ownerChoice,
          ownerAsSpectator,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Could not create room right now. Please try again.');
        return;
      }
      onDirtyChange?.(false);
      onJoinedRoom({ roomId: json.roomId, code: json.code, inviteToken: json.inviteToken });
    } catch {
      setError('Unable to connect to live rooms right now. Please try again shortly.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <TopNav tab="CREATE" setTab={setTab} />
        <p className="kicker">Live Multiplayer · Host &amp; Play With Friends</p>
        <h1 className="title sm">Create Multiplayer Room</h1>

        <div className="setup-panel">
          <div className="setup-controls">
            <label className="field">
              <span className="field-label">Room Title</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} />
            </label>
            <div className="field">
              <span className="field-label">Visibility</span>
              <BroadcastSelect
                ariaLabel="Visibility"
                value={visibility}
                options={VISIBILITY_OPTIONS}
                onChange={setVisibility}
              />
            </div>
            <div className="field">
              <span className="field-label">Season / Ruleset</span>
              <BroadcastSelect
                ariaLabel="Season or Ruleset"
                value={seasonId}
                options={SEASON_CATALOGUE.map((c) => ({
                  value: c.id,
                  label: c.title,
                  hint: c.subtitle,
                  badge: c.ruleset.format,
                }))}
                onChange={setSeasonId}
              />
            </div>
            <div className="field">
              <span className="field-label">AI Difficulty</span>
              <BroadcastSelect
                ariaLabel="AI Difficulty"
                value={aiDifficulty}
                options={DIFFICULTY_OPTIONS}
                onChange={setAiDifficulty}
              />
            </div>
          </div>

          <div className="setup-checks">
            <label className="check-field"><input type="checkbox" checked={aiFill} onChange={(e) => setAiFill(e.target.checked)} /><span>AI Fill Open Franchises</span></label>
            <label className="check-field"><input type="checkbox" checked={spectatorsAllowed} onChange={(e) => setSpectatorsAllowed(e.target.checked)} /><span>Allow Spectators</span></label>
            <label className="check-field">
              <input
                type="checkbox"
                checked={Boolean(base.retention?.enabled) && includeRetentions}
                disabled={!base.retention?.enabled}
                onChange={(e) => setIncludeRetentions(e.target.checked)}
              />
              <span>{base.retention?.enabled ? 'Pre-auction Retentions' : 'Retentions (0 · Clean Slate)'}</span>
            </label>
            <label className="check-field"><input type="checkbox" checked={useCustom} onChange={(e) => setUseCustom(e.target.checked)} /><span>Custom Room Rules</span></label>
          </div>
        </div>

        {useCustom && (
          <div className="custom-box">
            <p className="badge custom">CUSTOM RULES ACTIVE · VISIBLE TO ALL PLAYERS IN LOBBY</p>
            <div className="setup-controls">
              <label className="field"><span className="field-label">Purse (Cr)</span><input type="number" min={20} max={300} value={purseCr} onChange={(e) => setPurseCr(Number(e.target.value))} /></label>
              <label className="field"><span className="field-label">Squad Min</span><input type="number" min={5} max={25} value={squadMin} onChange={(e) => setSquadMin(Number(e.target.value))} /></label>
              <label className="field"><span className="field-label">Squad Max</span><input type="number" min={10} max={30} value={squadMax} onChange={(e) => setSquadMax(Number(e.target.value))} /></label>
              <label className="field"><span className="field-label">Overseas Max</span><input type="number" min={1} max={12} value={overseasMax} onChange={(e) => setOverseasMax(Number(e.target.value))} /></label>
              <div className="field">
                <span className="field-label">Timer</span>
                <BroadcastSelect
                  ariaLabel="Timer"
                  value={timerKey}
                  options={TIMER_OPTIONS}
                  onChange={setTimerKey}
                />
              </div>
              <label className="check-field"><input type="checkbox" checked={rtmEnabled} onChange={(e) => setRtmEnabled(e.target.checked)} /><span>RTM Enabled</span></label>
              <label className="check-field"><input type="checkbox" checked={acceleratedEnabled} onChange={(e) => setAcceleratedEnabled(e.target.checked)} /><span>Accelerated Rounds</span></label>
            </div>
          </div>
        )}

        <fieldset className="picker">
          <legend>Choose Your Team (or Spectate as Host)</legend>
          <div className="picker-grid">
            {IPL_FRANCHISES.map((x) => (
              <label key={x.id} className={`pick ${ownerChoice === x.id ? 'on' : ''}`} style={{ ['--tc' as string]: x.color }}>
                <input type="radio" name="create-fr" value={x.id} checked={ownerChoice === x.id} onChange={() => setOwnerChoice(x.id)} />
                <span className="pick-head">
                  {x.logo && <img src={x.logo} alt="" className="team-logo" />}
                  <span className="pick-code">{x.short}</span>
                </span>
                <span className="pick-name">{x.name}</span>
              </label>
            ))}
            <label className={`pick spectate-pick ${ownerChoice === '__SPECTATE__' ? 'on' : ''}`} style={{ ['--tc' as string]: '#475569' }}>
              <input
                type="radio"
                name="create-fr"
                value="__SPECTATE__"
                checked={ownerChoice === '__SPECTATE__'}
                onChange={() => setOwnerChoice('__SPECTATE__')}
              />
              <span className="pick-head">
                <span className="pick-code">SPEC</span>
              </span>
              <span className="pick-name">Spectate Only (Manage Room, No Team)</span>
            </label>
          </div>
        </fieldset>

        {error && <p className="error-msg">{error}</p>}
        <button className="cta" disabled={busy} onClick={() => void handleCreate()}>
          {busy
            ? 'Creating Room…'
            : ownerChoice === '__SPECTATE__'
              ? 'Create Room as Spectator Host'
              : `Create Room as ${IPL_FRANCHISES.find((f) => f.id === ownerChoice)?.short ?? 'Team'}`}
        </button>
      </div>
    </main>
  );
}

export function PublicRoomsView({
  setTab,
  onJoinCode,
}: {
  setTab: (t: NavTab) => void;
  onJoinCode: (params: { code: string; asSpectator?: boolean }) => void;
}) {
  const [rooms, setRooms] = useState<PublicRoomItem[]>([]);
  const [codeInput, setCodeInput] = useState('');
  const [visFilter, setVisFilter] = useState<'ALL' | 'PUBLIC' | 'PRIVATE'>('ALL');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/rooms');
      const json = await res.json();
      setRooms(json.rooms ?? []);
    } catch {
      setError('Unable to load live rooms right now. Please try refreshing.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const sock = io('/', { transports: ['websocket', 'polling'] });
    sock.on('connect', () => {
      sock.emit('rooms:subscribe');
    });
    sock.on('rooms:updated', (list: PublicRoomItem[]) => {
      if (Array.isArray(list)) {
        setRooms(list);
        setLoading(false);
        setError('');
      }
    });
    return () => {
      sock.emit('rooms:unsubscribe');
      sock.disconnect();
    };
  }, []);

  const filteredRooms = rooms.filter((r) => visFilter === 'ALL' || r.visibility === visFilter);

  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <TopNav tab="PUBLIC" setTab={setTab} />
        <p className="kicker">Public &amp; Private Rooms · Host Approval for Private</p>
        <h1 className="title sm">Join Rooms</h1>

        <div className="join-code-bar">
          <input
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder="Enter 6-character room code…"
            maxLength={8}
          />
          <button className="cta sm-cta" disabled={!codeInput.trim()} onClick={() => onJoinCode({ code: codeInput.trim() })}>
            Join as Manager
          </button>
          <button className="ghost" disabled={!codeInput.trim()} onClick={() => onJoinCode({ code: codeInput.trim(), asSpectator: true })}>
            Watch as Spectator
          </button>
          <button className="ghost" onClick={() => void load()}>Refresh</button>
        </div>

        <div className="room-filter-bar" role="tablist" aria-label="Filter rooms by visibility">
          <button type="button" className={`room-filter-btn ${visFilter === 'ALL' ? 'on' : ''}`} onClick={() => setVisFilter('ALL')}>
            All Rooms ({rooms.length})
          </button>
          <button type="button" className={`room-filter-btn ${visFilter === 'PUBLIC' ? 'on' : ''}`} onClick={() => setVisFilter('PUBLIC')}>
            Public ({rooms.filter((r) => r.visibility === 'PUBLIC').length})
          </button>
          <button type="button" className={`room-filter-btn ${visFilter === 'PRIVATE' ? 'on' : ''}`} onClick={() => setVisFilter('PRIVATE')}>
            Private ({rooms.filter((r) => r.visibility === 'PRIVATE').length})
          </button>
        </div>

        {error && <p className="error-msg">{error}</p>}
        {loading ? <p className="muted">Loading live rooms…</p> : filteredRooms.length === 0 ? (
          <p className="muted">No live rooms active right now. Create a room or enter a room code to start!</p>
        ) : (
          <div className="room-list">
            {filteredRooms.map((r) => {
              const isPrivate = r.visibility === 'PRIVATE';
              return (
                <article key={r.roomId} className={`room-card ${isPrivate ? 'is-private' : ''}`}>
                  <div>
                    <div className="season-top">
                      <span className="badge sm good">● LIVE · {r.onlineCount ?? 1} ONLINE</span>
                      <span className={`badge sm ${isPrivate ? 'custom' : 'good'}`}>
                        {isPrivate ? 'PRIVATE · APPROVAL REQUIRED' : 'PUBLIC · OPEN'}
                      </span>
                      <span className="badge sm">{r.format}</span>
                      {r.rulesMode === 'CUSTOM' && <span className="badge sm custom">CUSTOM RULES</span>}
                      <span className="badge sm">{r.status}</span>
                    </div>
                    <h3>{r.title} <small className="muted">({r.code})</small></h3>
                    <p className="muted">{r.seasonTitle} · {r.occupiedSeats}/{r.totalSeats} seats · {r.spectatorsCount} spectators · AI {r.aiDifficulty}</p>
                  </div>
                  <div className="room-card-btns">
                    <button className="cta sm-cta" onClick={() => onJoinCode({ code: r.code })}>
                      {isPrivate ? 'Request to Join' : 'Join'}
                    </button>
                    {r.spectatorsAllowed && (
                      <button className="ghost" onClick={() => onJoinCode({ code: r.code, asSpectator: true })}>
                        {isPrivate ? 'Request Spectate' : 'Spectate'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

export function CareerAndProfileView({
  profile,
  onUpdateProfile,
  setTab,
  onDirtyChange,
}: {
  profile: UserProfile;
  onUpdateProfile: (next: UserProfile) => void;
  setTab: (t: NavTab) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [name, setName] = useState(profile.displayName);
  const [fav, setFav] = useState(profile.favoriteFranchiseId);
  const [sound, setSound] = useState(profile.sound);
  const [reducedMotion, setReducedMotion] = useState(profile.reducedMotion);
  const [saved, setSaved] = useState(false);

  const hasUnsaved =
    name.trim() !== profile.displayName ||
    fav !== profile.favoriteFranchiseId ||
    sound !== profile.sound ||
    reducedMotion !== profile.reducedMotion;

  useEffect(() => {
    onDirtyChange?.(hasUnsaved);
    return () => onDirtyChange?.(false);
  }, [hasUnsaved, onDirtyChange]);

  const save = () => {
    const next: UserProfile = {
      ...profile,
      displayName: name.trim() || 'Manager',
      favoriteFranchiseId: fav,
      sound,
      reducedMotion,
    };
    saveProfile(next);
    onUpdateProfile(next);
    onDirtyChange?.(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <TopNav tab="CAREER" setTab={setTab} />
        <p className="kicker">Profile · Preferences · Career Log</p>
        <h1 className="title sm">Career &amp; Settings</h1>

        <div className="setup-panel">
          <div className="setup-controls">
            <label className="field">
              <span className="field-label">Manager Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
            </label>
            <div className="field">
              <span className="field-label">Favorite Franchise</span>
              <BroadcastSelect
                ariaLabel="Favorite Franchise"
                value={fav}
                options={IPL_FRANCHISES.map((f) => ({
                  value: f.id,
                  label: f.name,
                  badge: f.short,
                  logo: f.logo,
                  swatch: f.color,
                }))}
                onChange={setFav}
              />
            </div>
            <label className="check-field"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /><span>Sound Effects Enabled</span></label>
            <label className="check-field"><input type="checkbox" checked={reducedMotion} onChange={(e) => setReducedMotion(e.target.checked)} /><span>Reduced Motion Mode</span></label>
          </div>
        </div>
        <button className="cta sm-cta" onClick={save}>{saved ? 'Saved!' : 'Save Preferences'}</button>

        <h2 className="subhead">My Auction Results ({profile.career.length})</h2>
        {profile.career.length === 0 ? (
          <p className="muted">Complete a solo or multiplayer auction to record your career history here.</p>
        ) : (
          <ol className="table">
            {profile.career.map((c) => (
              <li key={c.id}>
                <span>#{c.rank}</span>
                <b>{c.franchiseName} · {c.seasonTitle}</b>
                <span>{c.mode}</span>
                <span>{c.squadSize} players · {formatLakh(c.purseLeft)} left</span>
                <span>{c.meetsMinimum ? 'Legal' : 'Short'}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </main>
  );
}
