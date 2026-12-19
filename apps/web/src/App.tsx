import { useEffect, useState, useSyncExternalStore } from 'react';
import { RemoteHost, SoloHost, type AuctionHost, type SoloConfig } from './host';
import { Arena } from './components/Arena';
import { ReplayViewer, type ReplaySource } from './components/ReplayViewer';
import {
  CareerAndProfileView,
  HistoricalCatalogueView,
  HomeView,
  PublicRoomsView,
  RoomCreateView,
  SoloSetupView,
  type NavTab,
} from './components/LobbyAndSetup';
import { setSound } from './sound';
import { loadProfile, saveProfile, type UserProfile } from './storage';
import { Backdrop } from './Backdrop';

export function App() {
  const [profile, setProfile] = useState<UserProfile>(() => loadProfile());
  const [tab, setTab] = useState<NavTab>('HOME');
  const [host, setHost] = useState<AuctionHost | null>(null);
  const [replay, setReplay] = useState<ReplaySource | null>(null);

  useEffect(() => setSound(profile.sound), [profile.sound]);
  useEffect(() => {
    document.body.classList.toggle('reduced-motion', profile.reducedMotion);
  }, [profile.reducedMotion]);

  useEffect(() => () => host?.stop(), [host]);

  // Support deep-link invites: ?room=CODE&token=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    const token = params.get('token') ?? undefined;
    if (code && !host) {
      const rh = new RemoteHost({
        clientId: profile.clientId,
        displayName: profile.displayName,
        code,
        inviteToken: token,
      });
      setHost(rh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateSound = (on: boolean) => {
    const next = { ...profile, sound: on };
    saveProfile(next);
    setProfile(next);
  };

  const launchSolo = (cfg: SoloConfig) => {
    const h = new SoloHost(cfg);
    setHost(h);
    h.start();
  };

  const joinRemote = (params: { roomId?: string; code?: string; inviteToken?: string; asSpectator?: boolean }) => {
    const rh = new RemoteHost({
      clientId: profile.clientId,
      displayName: profile.displayName,
      roomId: params.roomId,
      code: params.code,
      inviteToken: params.inviteToken,
      asSpectator: params.asSpectator,
    });
    setHost(rh);
  };

  const exitHost = () => {
    host?.stop();
    setHost(null);
    setProfile(loadProfile());
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  if (replay) {
    return <ReplayViewer source={replay} onClose={() => setReplay(null)} />;
  }

  if (host) {
    if (host instanceof RemoteHost) {
      return (
        <RemoteArenaWrapper
          remote={host}
          sound={profile.sound}
          setSound={updateSound}
          onExit={exitHost}
          onOpenReplay={(src) => { exitHost(); setReplay(src); }}
        />
      );
    }
    return (
      <Arena
        host={host}
        sound={profile.sound}
        setSound={updateSound}
        onExit={exitHost}
        onOpenReplay={(src) => { exitHost(); setReplay(src); }}
      />
    );
  }

  switch (tab) {
    case 'SOLO':
      return <SoloSetupView profile={profile} setTab={setTab} onStartSolo={launchSolo} />;
    case 'CREATE':
      return <RoomCreateView profile={profile} setTab={setTab} onJoinedRoom={joinRemote} />;
    case 'PUBLIC':
      return <PublicRoomsView setTab={setTab} onJoinCode={joinRemote} />;
    case 'HISTORY':
      return <HistoricalCatalogueView setTab={setTab} onOpenReplay={setReplay} />;
    case 'CAREER':
      return <CareerAndProfileView profile={profile} onUpdateProfile={setProfile} setTab={setTab} />;
    default:
      return (
        <HomeView
          setTab={setTab}
          onQuickSolo={() => setTab('SOLO')}
        />
      );
  }
}

function RemoteArenaWrapper({
  remote,
  sound,
  setSound,
  onExit,
  onOpenReplay,
}: {
  remote: RemoteHost;
  sound: boolean;
  setSound: (b: boolean) => void;
  onExit: () => void;
  onOpenReplay: (source: ReplaySource) => void;
}) {
  useSyncExternalStore(remote.subscribe, remote.getVersion);
  if (!remote.hasLoaded()) {
    return (
      <main className="select">
        <Backdrop hot={false} />
        <div className="select-inner">
          <p className="kicker">Connecting to authoritative server…</p>
          <h1 className="title sm">Joining Room</h1>
          {remote.lastRejection && <p className="error-msg">Error: {remote.lastRejection.reason}</p>}
          <button className="ghost" onClick={onExit}>Cancel</button>
        </div>
      </main>
    );
  }
  return <Arena host={remote} sound={sound} setSound={setSound} onExit={onExit} onOpenReplay={onOpenReplay} />;
}
