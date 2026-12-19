import type {
  AiDifficulty, AuctionEvent, AuctionSnapshot, CustomRulesetInput, RulesMode, Verification,
} from '@cricket/engine';

export type RoomVisibility = 'PUBLIC' | 'PRIVATE';
export type MemberRole = 'OWNER' | 'PLAYER' | 'SPECTATOR';

export interface RoomParticipant {
  clientId: string;
  displayName: string;
  role: MemberRole;
  franchiseId: string | null;
  ready: boolean;
  connected: boolean;
  muted: boolean;
}

export interface JoinRequest {
  clientId: string;
  displayName: string;
  asSpectator: boolean;
  requestedAt: number;
}

export interface ChatMessage {
  id: string;
  clientId: string;
  displayName: string;
  franchiseId: string | null;
  text: string;
  at: number;
  system?: boolean;
}

export interface PublicRoomSummary {
  roomId: string;
  code: string;
  title: string;
  visibility: RoomVisibility;
  seasonId: string;
  seasonTitle: string;
  format: string;
  rulesMode: RulesMode;
  verification: Verification;
  status: string;
  occupiedSeats: number;
  totalSeats: number;
  onlineCount: number;
  spectatorsCount: number;
  spectatorsAllowed: boolean;
  aiFill: boolean;
  aiDifficulty: AiDifficulty;
}

export interface RoomConfigPayload {
  title?: string;
  visibility: RoomVisibility;
  seasonId: string;
  aiFill: boolean;
  aiDifficulty: AiDifficulty;
  spectatorsAllowed: boolean;
  seed?: number;
  customOverrides?: CustomRulesetInput;
  includeRetentions?: boolean;
  displayName: string;
  clientId: string;
  preferredFranchiseId?: string;
  ownerAsSpectator?: boolean;
}

export interface RoomSnapshotEnvelope {
  roomId: string;
  code: string;
  title: string;
  visibility: RoomVisibility;
  inviteToken?: string;
  seasonId: string;
  aiFill: boolean;
  aiDifficulty: AiDifficulty;
  spectatorsAllowed: boolean;
  ownerClientId: string;
  participants: RoomParticipant[];
  joinRequests?: JoinRequest[];
  chat: ChatMessage[];
  auction: AuctionSnapshot;
  events: AuctionEvent[];
  serverTimestamp: number;
}
