import fs from 'node:fs';
import path from 'node:path';
import type { AiDifficulty, AuctionEvent, AuctionInit } from '@cricket/engine';
import type { ChatMessage, JoinRequest, RoomParticipant, RoomVisibility } from './protocol';

export interface PersistedRoomRecord {
  roomId: string;
  code: string;
  inviteToken: string;
  title: string;
  visibility: RoomVisibility;
  seasonId: string;
  aiFill: boolean;
  aiDifficulty: AiDifficulty;
  spectatorsAllowed: boolean;
  ownerClientId: string;
  participants: RoomParticipant[];
  joinRequests?: JoinRequest[];
  chat: ChatMessage[];
  init: AuctionInit;
  events: AuctionEvent[];
  createdAt: number;
}

export class RoomStore {
  private filePath: string | null;

  constructor(filePath: string | null = path.resolve(process.cwd(), '.data/rooms.json')) {
    this.filePath = filePath;
    if (this.filePath) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    }
  }

  loadAll(): PersistedRoomRecord[] {
    if (!this.filePath || !fs.existsSync(this.filePath)) return [];
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  saveAll(records: PersistedRoomRecord[]): void {
    if (!this.filePath) return;
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(records), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }
}
