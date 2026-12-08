import type { Character } from './bearScene';

interface PetWindow {
  startDragging(): Promise<void>;
  listen<T>(event: string, callback: (event: { payload: T }) => void): Promise<() => void>;
}

export interface PetPreferences {
  character: Character;
  scale: number;
  opacity: number;
  alwaysOnTop: boolean;
  keyProjection: boolean;
  devicesFacePet: boolean;
}

export type PreferenceChange =
  | {
      [Name in keyof PetPreferences]: { kind: Name; value: PetPreferences[Name] };
    }[keyof PetPreferences]
  | { kind: 'autostart' | 'overFullscreen'; value: boolean };

export interface PetSettings {
  preferences: PetPreferences;
  inputEnabled: boolean;
  autostart: boolean;
  gameMode?: boolean;
  macosInput?: MacosInputStatus;
  overFullscreen?: boolean;
}

export type MacosInputStatus = 'running' | 'paused' | 'needsPermission' | 'unavailable' | 'unsupported';

export type CoarseState = 'idle' | 'typing' | 'playing' | 'slacking' | 'sleeping';
export type PairRole = 'host' | 'guest';
export type PairPhase = 'idle' | 'waiting' | 'connected' | 'addressChanged' | 'failed';

export interface Ipv6Check {
  hasGlobal: boolean;
  global?: string | null;
  outboundOk: boolean;
  detail: string;
}

export interface PairStatus {
  phase: PairPhase;
  role?: PairRole | null;
  code?: string | null;
  detail: string;
  peerState?: CoarseState | null;
  hostCharacter?: Character | null;
  remainingSecs?: number | null;
  canHost?: boolean;
  peerAgeSecs?: number | null;
}

declare global {
  interface Window {
    __TAURI__?: {
      window: { getCurrentWindow(): PetWindow };
      core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
    };
  }
}

export const tauri = window.__TAURI__;
