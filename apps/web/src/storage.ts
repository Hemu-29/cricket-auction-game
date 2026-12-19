export interface CareerRecord {
  id: string;
  playedAt: number;
  mode: 'SOLO' | 'MULTIPLAYER';
  seasonTitle: string;
  rulesMode: string;
  franchiseId: string;
  franchiseName: string;
  rank: number;
  squadSize: number;
  purseLeft: number;
  meetsMinimum: boolean;
  seed: number;
}

export interface UserProfile {
  clientId: string;
  displayName: string;
  favoriteFranchiseId: string;
  sound: boolean;
  reducedMotion: boolean;
  career: CareerRecord[];
}

const KEY = 'gavel_night_v1_profile';

function makeClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `u-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

export function loadProfile(): UserProfile {
  const fallback: UserProfile = {
    clientId: makeClientId(),
    displayName: 'Manager',
    favoriteFranchiseId: 'csk',
    sound: true,
    reducedMotion: false,
    career: [],
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      saveProfile(fallback);
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    return {
      ...fallback,
      ...parsed,
      clientId: parsed.clientId || fallback.clientId,
      career: Array.isArray(parsed.career) ? parsed.career : [],
    };
  } catch {
    return fallback;
  }
}

export function saveProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota failures
  }
}

export function appendCareerRecord(rec: CareerRecord): UserProfile {
  const p = loadProfile();
  if (p.career.some((c) => c.id === rec.id)) return p;
  const next: UserProfile = { ...p, career: [rec, ...p.career].slice(0, 30) };
  saveProfile(next);
  return next;
}
