import { useEffect, useMemo, useState } from 'react';
import {
  Auction,
  buildReplayTimeline,
  formatLakh,
  type AuctionInit,
  type AuctionEvent,
} from '@cricket/engine';
import { Backdrop } from '../Backdrop';
import { BroadcastSelect } from './FormControls';
import { Portrait, roleLabel } from '../Portrait';

export interface ReplaySource {
  title: string;
  init: AuctionInit;
  events: AuctionEvent[];
}

function replayToSequence(source: ReplaySource, targetSeq: number): Auction {
  const a = new Auction(source.init);
  for (const ev of source.events) {
    if (ev.sequence > targetSeq) break;
    switch (ev.type) {
      case 'AUCTION_STARTED':
        a.start(ev.at);
        break;
      case 'BID_ACCEPTED':
        a.bid({
          franchiseId: String(ev.payload.franchiseId),
          amount: Number(ev.payload.amount),
          commandId: `rep-${ev.sequence}`,
          now: ev.at,
        });
        break;
      case 'PLAYER_WITHDRAWN':
        a.withdrawPlayer(String(ev.payload.playerId), ev.at);
        break;
      case 'RTM_EXERCISED':
        a.rtmDecision({ franchiseId: String(ev.payload.formerFranchiseId), exercise: true, commandId: `rep-${ev.sequence}`, now: ev.at });
        break;
      case 'RTM_PASSED':
        a.rtmDecision({ franchiseId: String(ev.payload.formerFranchiseId), exercise: false, commandId: `rep-${ev.sequence}`, now: ev.at });
        break;
      case 'RTM_RAISED':
        a.rtmRaise({ franchiseId: String(ev.payload.provisionalWinnerId), raiseTo: Number(ev.payload.raisedBid), commandId: `rep-${ev.sequence}`, now: ev.at });
        break;
      case 'RTM_MATCHED':
        if (a.rtm?.stage === 'DECISION') {
          a.rtmDecision({ franchiseId: String(ev.payload.franchiseId), exercise: true, commandId: `rep-${ev.sequence}`, now: ev.at });
        } else {
          a.rtmMatch({ franchiseId: String(ev.payload.franchiseId), match: true, commandId: `rep-${ev.sequence}`, now: ev.at });
        }
        break;
      case 'RTM_DECLINED':
        a.rtmMatch({ franchiseId: String(ev.payload.formerFranchiseId), match: false, commandId: `rep-${ev.sequence}`, now: ev.at });
        break;
      case 'PLAYER_RECALLED':
        a.recallPlayer({ franchiseId: String(ev.payload.franchiseId), playerId: String(ev.payload.playerId), commandId: `rep-${ev.sequence}`, now: ev.at });
        break;
      case 'ACCELERATED_STARTED':
        a.startAccelerated(ev.at);
        break;
      case 'AUCTION_PAUSED':
        a.pause(ev.at);
        break;
      case 'AUCTION_RESUMED':
        a.resume(ev.at);
        break;
      case 'LOT_OPENED':
      case 'PLAYER_SOLD':
      case 'PLAYER_UNSOLD':
      case 'ACCELERATED_PREP_OPENED':
      case 'AUCTION_COMPLETED':
        if (a.live && ev.at >= a.live.deadline) a.tick(ev.at);
        else if (a.phase === 'BETWEEN' && ev.at >= a.nextLotAt) a.tick(ev.at);
        else if (a.phase === 'RTM' && a.rtm && ev.at >= a.rtm.deadline) a.tick(ev.at);
        break;
    }
  }
  return a;
}

export function ReplayViewer({ source, onClose }: { source: ReplaySource; onClose: () => void }) {
  const fullAuction = useMemo(() => replayToSequence(source, Number.MAX_SAFE_INTEGER), [source]);
  const timeline = useMemo(() => buildReplayTimeline(fullAuction), [fullAuction]);
  const maxSeq = timeline[timeline.length - 1]?.sequence ?? 0;

  const [seq, setSeq] = useState(Math.min(2, maxSeq));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(2);

  useEffect(() => {
    if (!playing) return;
    if (seq >= maxSeq) { setPlaying(false); return; }
    const id = window.setInterval(() => {
      setSeq((s) => {
        if (s >= maxSeq) { setPlaying(false); return s; }
        return s + 1;
      });
    }, Math.round(700 / speed));
    return () => window.clearInterval(id);
  }, [playing, speed, maxSeq, seq]);

  const currentAuction = useMemo(() => replayToSequence(source, seq), [source, seq]);
  const currentStep = timeline.find((t) => t.sequence === seq);
  const lotMarkers = useMemo(() => timeline.filter((t) => t.type === 'LOT_OPENED'), [timeline]);

  const activePlayerId = currentAuction.live?.playerId ?? currentAuction.rtm?.playerId ?? currentStep?.playerId;
  const activePlayer = activePlayerId ? currentAuction.players.get(activePlayerId) : undefined;
  const leader = currentAuction.live?.leader ? currentAuction.franchise(currentAuction.live.leader) : undefined;

  return (
    <main className="replay-shell">
      <Backdrop hot={Boolean(leader)} />
      <header className="strip">
        <div className="strip-l">
          <strong className="brand">Replay Viewer</strong>
          <span className="badge sm">{source.title}</span>
        </div>
        <div className="strip-c">Event {seq} / {maxSeq} · Phase: {currentAuction.phase}</div>
        <div className="strip-r">
          <button className="ghost" onClick={onClose}>Back</button>
        </div>
      </header>

      <div className="replay-body">
        <section className="replay-stage">
          <div className="led" style={{ ['--tc' as string]: leader?.color ?? '#6b7a99' }}>
            {activePlayer ? (
              <>
                <div className="led-portrait"><Portrait player={activePlayer} shirt={leader?.color} /></div>
                <div className="led-info">
                  <div className="chips">
                    <span className="chip">{roleLabel(activePlayer.role)}</span>
                    <span className="chip">{activePlayer.overseas ? `Overseas · ${activePlayer.nation}` : 'Home'}</span>
                    {activePlayer.set && <span className="chip">{activePlayer.set}</span>}
                  </div>
                  <h2 className="pname">{activePlayer.name}</h2>
                  <p className="ptag">{currentStep?.summary ?? activePlayer.tag}</p>
                  <dl className="prices">
                    <div><dt>Base</dt><dd>{formatLakh(activePlayer.basePrice)}</dd></div>
                    <div className={`current ${leader ? 'has' : ''}`}>
                      <dt>{currentAuction.live?.bid ? 'Bid' : 'Status'}</dt>
                      <dd>{currentAuction.live?.bid ? formatLakh(currentAuction.live.bid) : currentAuction.phase}</dd>
                    </div>
                  </dl>
                  {leader && <p className="leader" style={{ ['--tc' as string]: leader.color }}><span className="dot" />{leader.name}</p>}
                </div>
              </>
            ) : (
              <div className="led-wait">
                <p className="kicker">Replay Event #{seq}</p>
                <p className="pname">{currentStep?.summary ?? 'Ready to replay'}</p>
              </div>
            )}
          </div>

          <div className="replay-controls">
            <button className="ghost" onClick={() => { setPlaying(false); setSeq((s) => Math.max(1, s - 1)); }}>Prev</button>
            <button className="cta sm-cta" onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Play'}</button>
            <button className="ghost" onClick={() => { setPlaying(false); setSeq((s) => Math.min(maxSeq, s + 1)); }}>Next</button>
            <BroadcastSelect
              ariaLabel="Playback speed"
              compact
              value={String(speed)}
              options={[
                { value: '1', label: '1x Speed' },
                { value: '2', label: '2x Speed' },
                { value: '4', label: '4x Speed' },
              ]}
              onChange={(v) => setSpeed(Number(v) as 1 | 2 | 4)}
            />
            <BroadcastSelect
              ariaLabel="Jump to lot"
              compact
              value=""
              placeholder="Jump to lot…"
              options={lotMarkers.map((m) => ({
                value: String(m.sequence),
                label: `Lot #${m.lotIndex}: ${m.playerId ? fullAuction.player(m.playerId).name : ''}`,
              }))}
              onChange={(v) => {
                if (v) {
                  setPlaying(false);
                  setSeq(Number(v));
                }
              }}
            />
            <input
              type="range"
              aria-label="Replay timeline"
              min={1}
              max={Math.max(1, maxSeq)}
              value={seq}
              onChange={(e) => { setPlaying(false); setSeq(Number(e.target.value)); }}
              className="scrubber"
            />
          </div>

          <div className="replay-floor">
            {currentAuction.franchises.map((f) => (
              <div key={f.id} className="desk compact" style={{ ['--tc' as string]: f.color }}>
                <div className="desk-top">
                  {f.logo && <img src={f.logo} alt="" className="desk-logo" />}
                  <span className="desk-code">{f.short}</span>
                  <span>{f.squad.length}/{currentAuction.ruleset.squadMax}</span>
                </div>
                <div className="desk-purse">{formatLakh(f.purse)}</div>
              </div>
            ))}
          </div>
        </section>

        <aside className="replay-log" aria-label="Event inspector">
          <h3>Event log</h3>
          <ol>
            {timeline.slice(Math.max(0, seq - 14), seq + 6).map((item) => (
              <li
                key={item.sequence}
                className={item.sequence === seq ? 'active' : ''}
                onClick={() => { setPlaying(false); setSeq(item.sequence); }}
              >
                <span className="seq">#{item.sequence}</span>
                <span>{item.summary}</span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </main>
  );
}
