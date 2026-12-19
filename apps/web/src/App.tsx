import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { RemoteHost, SoloHost, type AuctionHost, type SoloConfig } from './host';
import { Arena } from './components/Arena';
import { ReplayViewer, type ReplaySource } from './components/ReplayViewer';
import {
  CareerAndProfileView,
  HomeView,
  PublicRoomsView,
  RoomCreateView,
  SoloSetupView,
  type NavTab,
} from './components/LobbyAndSetup';
import { setSound } from './sound';
import { loadProfile, saveProfile, type UserProfile } from './storage';
import { Backdrop } from './Backdrop';

const TAB_TO_PATH: Record<NavTab, string> = {
  HOME: '/',
  SOLO: '/solo',
  CREATE: '/create-room',
  PUBLIC: '/join-rooms',
  CAREER: '/career',
};

type RouteState =
  | { view: 'TAB'; tab: NavTab }
  | { view: 'ARENA'; mode: 'SOLO' | 'MULTIPLAYER'; code?: string }
  | { view: 'REPLAY' };

interface LeavePrompt {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

function tabFromPathname(pathname: string): NavTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  switch (clean) {
    case '/solo':
    case '/solo-auction':
      return 'SOLO';
    case '/create-room':
      return 'CREATE';
    case '/join-rooms':
      return 'PUBLIC';
    case '/career':
      return 'CAREER';
    default:
      return 'HOME';
  }
}

function roomCodeFromPathname(pathname: string): string | null {
  const m = pathname.match(/^\/room\/([A-Za-z0-9]+)\/?$/);
  return m ? m[1]!.toUpperCase() : null;
}

function getLeaveGuardInfo(
  activeHost: AuctionHost | null,
  activeReplay: ReplaySource | null,
  dirtyTab: NavTab | null,
): { title: string; message: string; confirmLabel: string } | null {
  if (activeReplay) return null;

  if (activeHost) {
    if (activeHost instanceof RemoteHost) {
      if (activeHost.kickedReason) return null;
      if (activeHost.pendingApproval) {
        return {
          title: 'Cancel Join Request?',
          message: `You are waiting for the host to approve your request to join "${activeHost.pendingApproval.roomTitle}". Do you want to leave and cancel this request?`,
          confirmLabel: 'Cancel Request & Leave',
        };
      }
      if (!activeHost.hasLoaded()) {
        if (activeHost.lastRejection) return null;
        return {
          title: 'Leave Room?',
          message: 'Still connecting to the live room. Do you want to cancel and leave?',
          confirmLabel: 'Leave',
        };
      }
      const phase = activeHost.state().phase;
      if (phase === 'COMPLETE') return null;
      if (phase === 'LOBBY') {
        if (activeHost.isOwner) {
          return {
            title: 'Close & Leave Room?',
            message: 'You are the room host. Leaving the lobby now will close this room for all joined players.',
            confirmLabel: 'Close & Leave',
          };
        }
        return {
          title: 'Leave Multiplayer Lobby?',
          message: 'Do you want to leave this multiplayer lobby and give up your selected team?',
          confirmLabel: 'Leave Lobby',
        };
      }
      return {
        title: 'Leave Live Auction?',
        message: 'A live multiplayer auction is currently underway. Are you sure you want to leave the room?',
        confirmLabel: 'Leave Auction',
      };
    }

    const phase = activeHost.state().phase;
    if (phase === 'COMPLETE') return null;
    return {
      title: 'Leave Solo Auction?',
      message: 'Your solo auction is still in progress. If you leave now, your current auction progress will be lost.',
      confirmLabel: 'Leave Auction',
    };
  }

  if (dirtyTab === 'CREATE') {
    return {
      title: 'Leave Room Setup?',
      message: 'You have custom room settings configured on this page. Leave without creating the room?',
      confirmLabel: 'Leave Page',
    };
  }
  if (dirtyTab === 'CAREER') {
    return {
      title: 'Discard Unsaved Settings?',
      message: 'You have unsaved profile settings changes. Do you want to leave without saving?',
      confirmLabel: 'Discard & Leave',
    };
  }
  return null;
}

export function App() {
  const [profile, setProfile] = useState<UserProfile>(() => loadProfile());
  const [tab, setTab] = useState<NavTab>(() => tabFromPathname(window.location.pathname));
  const [host, setHost] = useState<AuctionHost | null>(null);
  const [replay, setReplay] = useState<ReplaySource | null>(null);
  const [confirmLeave, setConfirmLeave] = useState<LeavePrompt | null>(null);

  const hostRef = useRef<AuctionHost | null>(null);
  const replayRef = useRef<ReplaySource | null>(null);
  const tabRef = useRef<NavTab>(tab);
  const dirtyTabRef = useRef<NavTab | null>(null);
  const bypassPopRef = useRef(false);
  const spaDepthRef = useRef(0);
  const currentUrlRef = useRef(window.location.pathname + window.location.search);
  const currentRouteRef = useRef<RouteState>({ view: 'TAB', tab });

  hostRef.current = host;
  replayRef.current = replay;
  tabRef.current = tab;

  const pushRoute = useCallback((route: RouteState, path: string) => {
    currentRouteRef.current = route;
    currentUrlRef.current = path;
    spaDepthRef.current += 1;
    window.history.pushState(route, '', path);
  }, []);

  const replaceRoute = useCallback((route: RouteState, path: string) => {
    currentRouteRef.current = route;
    currentUrlRef.current = path;
    window.history.replaceState(route, '', path);
  }, []);

  const performExitHost = useCallback((target?: AuctionHost | null) => {
    const h = target ?? hostRef.current;
    if (h?.leave) h.leave();
    else h?.stop();
    hostRef.current = null;
    setHost(null);
    setProfile(loadProfile());
  }, []);

  useEffect(() => setSound(profile.sound), [profile.sound]);
  useEffect(() => {
    document.body.classList.toggle('reduced-motion', profile.reducedMotion);
  }, [profile.reducedMotion]);

  useEffect(() => () => host?.stop(), [host]);

  // Initialize URL state & handle deep-link invites (?room=CODE&token=...) or /room/CODE
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const queryCode = params.get('room');
    const token = params.get('token') ?? undefined;
    const pathCode = roomCodeFromPathname(window.location.pathname);
    const code = queryCode || pathCode;

    if (code && !hostRef.current) {
      const rh = new RemoteHost({
        clientId: profile.clientId,
        displayName: profile.displayName,
        code,
        inviteToken: token,
      });
      setHost(rh);
      replaceRoute({ view: 'ARENA', mode: 'MULTIPLAYER', code }, `/room/${code}`);
      return;
    }

    const initialTab = tabFromPathname(window.location.pathname);
    const targetPath = TAB_TO_PATH[initialTab];
    replaceRoute({ view: 'TAB', tab: initialTab }, targetPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Warn on browser tab close / reload during active live games or rooms
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const guard = getLeaveGuardInfo(host, replay, null);
      if (guard && !confirmLeave) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [host, replay, confirmLeave]);

  // Handle Browser Back / Forward navigation
  useEffect(() => {
    const onPopState = (ev: PopStateEvent) => {
      if (bypassPopRef.current) {
        bypassPopRef.current = false;
        return;
      }

      const guard = getLeaveGuardInfo(hostRef.current, replayRef.current, dirtyTabRef.current);
      const nextState = ev.state as RouteState | null;
      const fallbackTab = nextState?.view === 'TAB' ? nextState.tab : tabFromPathname(window.location.pathname);
      const targetPath = nextState?.view === 'TAB' ? TAB_TO_PATH[nextState.tab] : TAB_TO_PATH[fallbackTab];

      if (guard) {
        // Snap URL back immediately while asking the user whether to leave
        window.history.pushState(currentRouteRef.current, '', currentUrlRef.current);
        setConfirmLeave({
          ...guard,
          onConfirm: () => {
            setConfirmLeave(null);
            dirtyTabRef.current = null;
            if (hostRef.current) performExitHost(hostRef.current);
            if (replayRef.current) setReplay(null);
            setTab(fallbackTab);
            currentRouteRef.current = { view: 'TAB', tab: fallbackTab };
            currentUrlRef.current = targetPath;
            bypassPopRef.current = true;
            window.history.back();
          },
        });
        return;
      }

      // Safe Back / Forward transition inside website
      if (replayRef.current && nextState?.view !== 'REPLAY') {
        setReplay(null);
      }
      if (hostRef.current && nextState?.view !== 'ARENA') {
        performExitHost(hostRef.current);
      }
      if (nextState?.view === 'TAB' || !nextState) {
        setTab(fallbackTab);
        currentRouteRef.current = { view: 'TAB', tab: fallbackTab };
        currentUrlRef.current = targetPath;
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [performExitHost]);

  const navigateTab = useCallback((next: NavTab) => {
    if (next === tabRef.current && !hostRef.current && !replayRef.current) return;
    const guard = getLeaveGuardInfo(hostRef.current, replayRef.current, dirtyTabRef.current);
    const apply = () => {
      dirtyTabRef.current = null;
      if (hostRef.current) performExitHost(hostRef.current);
      if (replayRef.current) setReplay(null);
      setTab(next);
      pushRoute({ view: 'TAB', tab: next }, TAB_TO_PATH[next]);
    };

    if (guard) {
      setConfirmLeave({
        ...guard,
        onConfirm: () => {
          setConfirmLeave(null);
          apply();
        },
      });
      return;
    }
    apply();
  }, [performExitHost, pushRoute]);

  const updateSound = (on: boolean) => {
    const next = { ...profile, sound: on };
    saveProfile(next);
    setProfile(next);
  };

  const launchSolo = (cfg: SoloConfig) => {
    dirtyTabRef.current = null;
    const h = new SoloHost(cfg);
    setHost(h);
    h.start();
    pushRoute({ view: 'ARENA', mode: 'SOLO' }, '/solo-auction');
  };

  const joinRemote = (params: { roomId?: string; code?: string; inviteToken?: string; asSpectator?: boolean }) => {
    dirtyTabRef.current = null;
    const rh = new RemoteHost({
      clientId: profile.clientId,
      displayName: profile.displayName,
      roomId: params.roomId,
      code: params.code,
      inviteToken: params.inviteToken,
      asSpectator: params.asSpectator,
    });
    setHost(rh);
    const path = params.code ? `/room/${params.code}` : '/room';
    pushRoute({ view: 'ARENA', mode: 'MULTIPLAYER', code: params.code }, path);
  };

  const requestExitHost = () => {
    const doExit = () => {
      dirtyTabRef.current = null;
      performExitHost(hostRef.current);
      if (spaDepthRef.current > 0) {
        spaDepthRef.current = Math.max(0, spaDepthRef.current - 1);
        bypassPopRef.current = true;
        window.history.back();
      } else {
        setTab('HOME');
        replaceRoute({ view: 'TAB', tab: 'HOME' }, '/');
      }
    };

    const guard = getLeaveGuardInfo(hostRef.current, replayRef.current, null);
    if (guard) {
      setConfirmLeave({
        ...guard,
        onConfirm: () => {
          setConfirmLeave(null);
          doExit();
        },
      });
      return;
    }
    doExit();
  };

  const openReplay = (src: ReplaySource) => {
    performExitHost(hostRef.current);
    setReplay(src);
    pushRoute({ view: 'REPLAY' }, '/replay');
  };

  const closeReplay = () => {
    setReplay(null);
    if (spaDepthRef.current > 0) {
      spaDepthRef.current = Math.max(0, spaDepthRef.current - 1);
      bypassPopRef.current = true;
      window.history.back();
    } else {
      setTab('HOME');
      replaceRoute({ view: 'TAB', tab: 'HOME' }, '/');
    }
  };

  const handleCreateDirty = useCallback((dirty: boolean) => {
    dirtyTabRef.current = dirty ? 'CREATE' : (dirtyTabRef.current === 'CREATE' ? null : dirtyTabRef.current);
  }, []);

  const handleCareerDirty = useCallback((dirty: boolean) => {
    dirtyTabRef.current = dirty ? 'CAREER' : (dirtyTabRef.current === 'CAREER' ? null : dirtyTabRef.current);
  }, []);

  let content: JSX.Element;
  if (replay) {
    content = <ReplayViewer source={replay} onClose={closeReplay} />;
  } else if (host) {
    if (host instanceof RemoteHost) {
      content = (
        <RemoteArenaWrapper
          remote={host}
          sound={profile.sound}
          setSound={updateSound}
          onExit={requestExitHost}
          onOpenReplay={openReplay}
        />
      );
    } else {
      content = (
        <Arena
          host={host}
          sound={profile.sound}
          setSound={updateSound}
          onExit={requestExitHost}
          onOpenReplay={openReplay}
        />
      );
    }
  } else {
    switch (tab) {
      case 'SOLO':
        content = <SoloSetupView profile={profile} setTab={navigateTab} onStartSolo={launchSolo} />;
        break;
      case 'CREATE':
        content = (
          <RoomCreateView
            profile={profile}
            setTab={navigateTab}
            onJoinedRoom={joinRemote}
            onDirtyChange={handleCreateDirty}
          />
        );
        break;
      case 'PUBLIC':
        content = <PublicRoomsView setTab={navigateTab} onJoinCode={joinRemote} />;
        break;
      case 'CAREER':
        content = (
          <CareerAndProfileView
            profile={profile}
            onUpdateProfile={setProfile}
            setTab={navigateTab}
            onDirtyChange={handleCareerDirty}
          />
        );
        break;
      default:
        content = <HomeView setTab={navigateTab} onQuickSolo={() => navigateTab('SOLO')} />;
    }
  }

  return (
    <>
      {content}
      {confirmLeave && (
        <ConfirmLeaveModal
          prompt={confirmLeave}
          onCancel={() => setConfirmLeave(null)}
        />
      )}
    </>
  );
}

function ConfirmLeaveModal({ prompt, onCancel }: { prompt: LeavePrompt; onCancel: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="confirm-backdrop" role="presentation" onClick={onCancel}>
      <div
        className="confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="leave-modal-title"
        aria-describedby="leave-modal-desc"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="confirm-head">
          <span className="confirm-icon" aria-hidden="true">!</span>
          <h2 id="leave-modal-title">{prompt.title}</h2>
        </div>
        <p id="leave-modal-desc">{prompt.message}</p>
        <div className="confirm-actions">
          <button type="button" className="ghost" onClick={onCancel}>Stay</button>
          <button type="button" className="cta sm-cta confirm-leave-btn" onClick={prompt.onConfirm}>
            {prompt.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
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
  if (remote.kickedReason) {
    return (
      <main className="select">
        <Backdrop hot={false} />
        <div className="select-inner">
          <div className="setup-panel status-panel">
            <p className="kicker">Room Notice</p>
            <h1 className="title sm">Access Ended</h1>
            <p className="lede">{remote.kickedReason}</p>
            <button className="cta sm-cta" onClick={onExit}>Back to Hub</button>
          </div>
        </div>
      </main>
    );
  }
  if (remote.pendingApproval) {
    return (
      <main className="select">
        <Backdrop hot={false} />
        <div className="select-inner">
          <div className="setup-panel status-panel">
            <p className="kicker">Private Room · Code {remote.pendingApproval.code}</p>
            <h1 className="title sm">Waiting for Host Approval</h1>
            <p className="lede">
              Your request to join <strong>{remote.pendingApproval.roomTitle}</strong> was sent to the room host.
              You will enter automatically as soon as they accept.
            </p>
            <button className="ghost" onClick={onExit}>Cancel Request</button>
          </div>
        </div>
      </main>
    );
  }
  if (!remote.hasLoaded()) {
    const errText = remote.lastRejection?.reason === 'ROOM_NOT_FOUND'
      ? 'Room not found or already closed.'
      : remote.lastRejection?.reason === 'BANNED_FROM_ROOM'
        ? 'You were removed from this room by the host.'
        : remote.lastRejection?.reason === 'SPECTATORS_DISABLED'
          ? 'Spectators are not allowed in this room.'
          : remote.lastRejection?.reason === 'ROOM_FULL'
            ? 'This room is currently full.'
            : remote.lastRejection?.reason;
    return (
      <main className="select">
        <Backdrop hot={false} />
        <div className="select-inner">
          <p className="kicker">Live Room</p>
          <h1 className="title sm">Joining Room…</h1>
          {errText && <p className="error-msg">{errText}</p>}
          <button className="ghost" onClick={onExit}>Cancel</button>
        </div>
      </main>
    );
  }
  return <Arena host={remote} sound={sound} setSound={setSound} onExit={onExit} onOpenReplay={onOpenReplay} />;
}
