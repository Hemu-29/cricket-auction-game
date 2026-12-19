import { useEffect, useState } from 'react';
import {
  IPL_FRANCHISES,
  SAMPLE_FRANCHISES,
  SEASON_CATALOGUE,
  TIMER_PROFILES,
  buildAuctionInit,
  findCatalogueEntry,
  formatLakh,
  runDeterministicSimulation,
  type AiDifficulty,
  type CustomRulesetInput,
} from '@cricket/engine';
import { Backdrop } from '../Backdrop';
import { saveProfile, type UserProfile } from '../storage';
import type { SoloConfig } from '../host';
import type { ReplaySource } from './ReplayViewer';

export type NavTab = 'HOME' | 'SOLO' | 'CREATE' | 'PUBLIC' | 'HISTORY' | 'CAREER';

interface PublicRoomItem {
  roomId: string;
  code: string;
  title: string;
  seasonTitle: string;
  format: string;
  rulesMode: string;
  verification: string;
  status: string;
  occupiedSeats: number;
  totalSeats: number;
  spectatorsCount: number;
  spectatorsAllowed: boolean;
  aiDifficulty: AiDifficulty;
}

export function TopNav({ tab, setTab }: { tab: NavTab; setTab: (t: NavTab) => void }) {
  const items: { id: NavTab; label: string }[] = [
    { id: 'HOME', label: 'Home' },
    { id: 'SOLO', label: 'Solo Auction' },
    { id: 'CREATE', label: 'Create Room' },
    { id: 'PUBLIC', label: 'Public Rooms' },
    { id: 'HISTORY', label: 'Historical & Replay' },
    { id: 'CAREER', label: 'Career & Settings' },
  ];
  return (
    <nav className="topnav" aria-label="Main navigation">
      <strong className="brand">Gavel Night</strong>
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
          <p className="kicker">IPL-first · Server-authoritative · 2.5D Auction Arena</p>
          <h1 className="title">Gavel Night</h1>
          <p className="lede">
            Run a full franchise auction against seeded AI managers or real friends in private and public rooms.
            Retentions, Raise-and-Match RTM, accelerated rounds, and deterministic event replay.
          </p>
          <div className="hero-ctas">
            <button className="cta" onClick={onQuickSolo}>Play Solo Auction</button>
            <button className="ghost lg-ghost" onClick={() => setTab('CREATE')}>Create Multiplayer Room</button>
            <button className="ghost lg-ghost" onClick={() => setTab('PUBLIC')}>Join by Code / Public</button>
          </div>
        </section>

        <section className="mode-cards" aria-label="Game modes">
          <article className="mode-card" onClick={() => setTab('SOLO')}>
            <span className="badge sm">SOLO MODE</span>
            <h3>Solo Franchise</h3>
            <p>Pick Mega or Mini rules, choose AI difficulty, test retentions &amp; RTM, and review coach insights.</p>
          </article>
          <article className="mode-card" onClick={() => setTab('CREATE')}>
            <span className="badge sm">MULTIPLAYER</span>
            <h3>Private &amp; Public Rooms</h3>
            <p>Invite friends via 6-character code or link. Supports custom rule overrides, spectators, and AI fill.</p>
          </article>
          <article className="mode-card" onClick={() => setTab('HISTORY')}>
            <span className="badge sm">CATALOGUE</span>
            <h3>Rulesets &amp; Replay</h3>
            <p>Inspect season rulesets with provenance badges and scrub any completed auction in the Replay Viewer.</p>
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
  const franchisePool = entry.useIplData ? IPL_FRANCHISES : SAMPLE_FRANCHISES;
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
        <p className="kicker">Solo Simulation · Deterministic Seed · 9 AI Managers</p>
        <h1 className="title sm">Solo Auction Setup</h1>

        <div className="setup-section">
          <h2>1. Season &amp; Ruleset</h2>
          <div className="season-grid">
            {SEASON_CATALOGUE.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`season-card ${c.id === seasonId ? 'on' : ''}`}
                onClick={() => setSeasonId(c.id)}
              >
                <div className="season-top">
                  <span className="badge sm">{c.ruleset.format}</span>
                  <span className="badge sm">{c.ruleset.verification}</span>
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

        <div className="setup-controls">
          <label className="field">
            <span>AI Difficulty</span>
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as AiDifficulty)}>
              <option value="casual">Casual (forgiving budgets)</option>
              <option value="competitive">Competitive (balanced)</option>
              <option value="ruthless">Ruthless (aggressive bidding)</option>
            </select>
          </label>
          <label className="field">
            <span>Auction Timer</span>
            <select value={timerKey} onChange={(e) => setTimerKey(e.target.value as 'standard' | 'fast' | 'blitz')}>
              <option value="standard">Standard (12s / 8s)</option>
              <option value="fast">Fast (7s / 5s)</option>
              <option value="blitz">Blitz (4s / 3s)</option>
            </select>
          </label>
          <label className="field">
            <span>Random Seed</span>
            <input value={seedText} onChange={(e) => setSeedText(e.target.value)} placeholder="2025" />
          </label>
          <label className="check-field">
            <input type="checkbox" checked={includeRetentions} onChange={(e) => setIncludeRetentions(e.target.checked)} />
            <span>Pre-auction Retentions</span>
          </label>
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
            includeRetentions,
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
}: {
  profile: UserProfile;
  setTab: (t: NavTab) => void;
  onJoinedRoom: (params: { roomId: string; code: string; inviteToken?: string }) => void;
}) {
  const [title, setTitle] = useState(`${profile.displayName}'s Auction`);
  const [visibility, setVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PRIVATE');
  const [seasonId, setSeasonId] = useState(SEASON_CATALOGUE[0]!.id);
  const [aiFill, setAiFill] = useState(true);
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('competitive');
  const [spectatorsAllowed, setSpectatorsAllowed] = useState(true);
  const [includeRetentions, setIncludeRetentions] = useState(true);
  const [useCustom, setUseCustom] = useState(false);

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
          includeRetentions,
          customOverrides,
          displayName: profile.displayName,
          clientId: profile.clientId,
          preferredFranchiseId: profile.favoriteFranchiseId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Could not create room. Is the multiplayer server running?');
        return;
      }
      onJoinedRoom({ roomId: json.roomId, code: json.code, inviteToken: json.inviteToken });
    } catch {
      setError('Cannot reach multiplayer server (port 4000). Start it with npm run dev:server.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <TopNav tab="CREATE" setTab={setTab} />
        <p className="kicker">Server-Authoritative Room · Socket.IO</p>
        <h1 className="title sm">Create Multiplayer Room</h1>

        <div className="setup-controls">
          <label className="field">
            <span>Room Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} />
          </label>
          <label className="field">
            <span>Visibility</span>
            <select value={visibility} onChange={(e) => setVisibility(e.target.value as 'PUBLIC' | 'PRIVATE')}>
              <option value="PRIVATE">Private (Code / Invite Link)</option>
              <option value="PUBLIC">Public (Listed in Browser)</option>
            </select>
          </label>
          <label className="field">
            <span>Season / Ruleset</span>
            <select value={seasonId} onChange={(e) => setSeasonId(e.target.value)}>
              {SEASON_CATALOGUE.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
          <label className="field">
            <span>AI Difficulty</span>
            <select value={aiDifficulty} onChange={(e) => setAiDifficulty(e.target.value as AiDifficulty)}>
              <option value="casual">Casual</option>
              <option value="competitive">Competitive</option>
              <option value="ruthless">Ruthless</option>
            </select>
          </label>
        </div>

        <div className="setup-checks">
          <label className="check-field"><input type="checkbox" checked={aiFill} onChange={(e) => setAiFill(e.target.checked)} /><span>AI Fill Open Franchises</span></label>
          <label className="check-field"><input type="checkbox" checked={spectatorsAllowed} onChange={(e) => setSpectatorsAllowed(e.target.checked)} /><span>Allow Spectators</span></label>
          <label className="check-field"><input type="checkbox" checked={includeRetentions} onChange={(e) => setIncludeRetentions(e.target.checked)} /><span>Pre-auction Retentions</span></label>
          <label className="check-field"><input type="checkbox" checked={useCustom} onChange={(e) => setUseCustom(e.target.checked)} /><span>Enable Custom Rule Overrides</span></label>
        </div>

        {useCustom && (
          <div className="custom-box">
            <p className="badge custom">CUSTOM ROOM · OVERRIDES WILL BE LOGGED IN LOBBY</p>
            <div className="setup-controls">
              <label className="field"><span>Purse (Cr)</span><input type="number" min={20} max={300} value={purseCr} onChange={(e) => setPurseCr(Number(e.target.value))} /></label>
              <label className="field"><span>Squad Min</span><input type="number" min={5} max={25} value={squadMin} onChange={(e) => setSquadMin(Number(e.target.value))} /></label>
              <label className="field"><span>Squad Max</span><input type="number" min={10} max={30} value={squadMax} onChange={(e) => setSquadMax(Number(e.target.value))} /></label>
              <label className="field"><span>Overseas Max</span><input type="number" min={1} max={12} value={overseasMax} onChange={(e) => setOverseasMax(Number(e.target.value))} /></label>
              <label className="field">
                <span>Timer</span>
                <select value={timerKey} onChange={(e) => setTimerKey(e.target.value as 'standard' | 'fast' | 'blitz')}>
                  <option value="standard">Standard (12s/8s)</option>
                  <option value="fast">Fast (7s/5s)</option>
                  <option value="blitz">Blitz (4s/3s)</option>
                </select>
              </label>
              <label className="check-field"><input type="checkbox" checked={rtmEnabled} onChange={(e) => setRtmEnabled(e.target.checked)} /><span>RTM Enabled</span></label>
              <label className="check-field"><input type="checkbox" checked={acceleratedEnabled} onChange={(e) => setAcceleratedEnabled(e.target.checked)} /><span>Accelerated Rounds</span></label>
            </div>
          </div>
        )}

        {error && <p className="error-msg">{error}</p>}
        <button className="cta" disabled={busy} onClick={() => void handleCreate()}>
          {busy ? 'Creating Room…' : 'Create & Enter Lobby'}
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
      setError('Multiplayer server unreachable on port 4000.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <TopNav tab="PUBLIC" setTab={setTab} />
        <p className="kicker">Room Discovery &amp; Invites</p>
        <h1 className="title sm">Public Rooms &amp; Join Code</h1>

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

        {error && <p className="error-msg">{error}</p>}
        {loading ? <p className="muted">Loading rooms…</p> : rooms.length === 0 ? (
          <p className="muted">No open public rooms right now. Create one or join with a private code!</p>
        ) : (
          <div className="room-list">
            {rooms.map((r) => (
              <article key={r.roomId} className="room-card">
                <div>
                  <div className="season-top">
                    <span className="badge sm">{r.format}</span>
                    <span className={`badge sm ${r.rulesMode === 'CUSTOM' ? 'custom' : ''}`}>{r.rulesMode}</span>
                    <span className="badge sm">{r.status}</span>
                  </div>
                  <h3>{r.title} <small className="muted">({r.code})</small></h3>
                  <p className="muted">{r.seasonTitle} · {r.occupiedSeats}/{r.totalSeats} seats · {r.spectatorsCount} spectators · AI {r.aiDifficulty}</p>
                </div>
                <div className="room-card-btns">
                  <button className="cta sm-cta" onClick={() => onJoinCode({ code: r.code })}>Join</button>
                  {r.spectatorsAllowed && (
                    <button className="ghost" onClick={() => onJoinCode({ code: r.code, asSpectator: true })}>Spectate</button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

export function HistoricalCatalogueView({
  setTab,
  onOpenReplay,
}: {
  setTab: (t: NavTab) => void;
  onOpenReplay: (source: ReplaySource) => void;
}) {
  const [simSeed, setSimSeed] = useState(2025);

  function launchReplay(entryId: string) {
    const entry = findCatalogueEntry(entryId);
    const init = buildAuctionInit({
      seasonId: entry.id,
      seed: simSeed,
      includeRetentions: true,
    });
    const sim = runDeterministicSimulation(init, 'competitive');
    onOpenReplay({
      title: entry.title,
      init,
      events: sim.events,
    });
  }

  return (
    <main className="select">
      <Backdrop hot={false} />
      <div className="select-inner">
        <TopNav tab="HISTORY" setTab={setTab} />
        <p className="kicker">Data Provenance · Verification Badges · Replay</p>
        <h1 className="title sm">Season Rulesets &amp; Replay</h1>
        <p className="lede">
          Historical integrity rule: seasons without fully audited official registers are marked <b>PARTIAL</b> or <b>SAMPLE</b> and never presented as authentic historical fact.
        </p>

        <div className="setup-controls">
          <label className="field">
            <span>Simulation Replay Seed</span>
            <input type="number" value={simSeed} onChange={(e) => setSimSeed(Number(e.target.value) || 2025)} />
          </label>
        </div>

        <div className="catalogue-list">
          {SEASON_CATALOGUE.map((c) => (
            <article key={c.id} className="cat-card">
              <div className="cat-head">
                <div>
                  <div className="season-top">
                    <span className="badge sm">{c.ruleset.format}</span>
                    <span className="badge sm">{c.ruleset.verification}</span>
                    <span className="badge sm">{c.ruleset.rulesMode}</span>
                  </div>
                  <h3>{c.title}</h3>
                  <p className="muted">{c.subtitle}</p>
                </div>
                <button className="cta sm-cta" onClick={() => launchReplay(c.id)}>Simulate &amp; Replay</button>
              </div>
              <div className="cat-specs">
                <span>Purse: <b>{formatLakh(c.ruleset.purse)}</b></span>
                {c.ruleset.overallSalaryCap && <span>Overall Cap: <b>{formatLakh(c.ruleset.overallSalaryCap)}</b></span>}
                <span>Squad: <b>{c.ruleset.squadMin}–{c.ruleset.squadMax}</b></span>
                <span>Overseas: <b>{c.ruleset.overseasMax}</b></span>
                <span>RTM: <b>{c.ruleset.rtm?.enabled ? c.ruleset.rtm.mode : 'Off'}</b></span>
              </div>
              <ul className="cat-notes">
                {c.disclosures.map((d, i) => <li key={i}>{d}</li>)}
              </ul>
              {c.ruleset.sources && c.ruleset.sources.length > 0 && (
                <div className="cat-sources">
                  <strong>Sources: </strong>
                  {c.ruleset.sources.map((s) => (
                    <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.publisher} ({s.retrievedAt})</a>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    </main>
  );
}

export function CareerAndProfileView({
  profile,
  onUpdateProfile,
  setTab,
}: {
  profile: UserProfile;
  onUpdateProfile: (next: UserProfile) => void;
  setTab: (t: NavTab) => void;
}) {
  const [name, setName] = useState(profile.displayName);
  const [fav, setFav] = useState(profile.favoriteFranchiseId);
  const [sound, setSound] = useState(profile.sound);
  const [reducedMotion, setReducedMotion] = useState(profile.reducedMotion);
  const [saved, setSaved] = useState(false);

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

        <div className="setup-controls">
          <label className="field">
            <span>Manager Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
          </label>
          <label className="field">
            <span>Favorite Franchise</span>
            <select value={fav} onChange={(e) => setFav(e.target.value)}>
              {IPL_FRANCHISES.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.short})</option>)}
            </select>
          </label>
          <label className="check-field"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /><span>Sound Effects Enabled</span></label>
          <label className="check-field"><input type="checkbox" checked={reducedMotion} onChange={(e) => setReducedMotion(e.target.checked)} /><span>Reduced Motion Mode</span></label>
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
