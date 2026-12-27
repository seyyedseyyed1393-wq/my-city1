import { createAudio, type AudioManager } from '@pillowfort/web-kit/audio';
import type { GameSettings } from '../types';

export type SfxKey =
  | 'click'
  | 'place'
  | 'upgrade'
  | 'collect'
  | 'train'
  | 'cannon'
  | 'hit'
  | 'explode'
  | 'victory'
  | 'defeat'
  | 'coin_transfer';

export class SoundEngine {
  private audio: AudioManager;
  private currentBgm: 'city' | 'battle' | null = null;
  private unlocked = false;
  private loaded = false;

  constructor() {
    this.audio = createAudio({
      bgmVolume: 0.45,
      sfxVolume: 0.75,
      defaultSfxMinGapMs: 55,
      muteStorageKey: 'my_city_muted',
    });
  }

  async preload(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    await this.audio.load({
      bgm_city: 'assets/audio/bgm_city.mp3',
      bgm_battle: 'assets/audio/bgm_battle.mp3',
      click: 'assets/audio/click.wav',
      place: 'assets/audio/place.wav',
      upgrade: 'assets/audio/upgrade.wav',
      collect: 'assets/audio/collect.wav',
      train: 'assets/audio/train.wav',
      cannon: 'assets/audio/cannon.wav',
      hit: 'assets/audio/hit.wav',
      explode: 'assets/audio/explode.wav',
      victory: 'assets/audio/victory.wav',
      defeat: 'assets/audio/defeat.wav',
      coin_transfer: 'assets/audio/coin_transfer.wav',
    });
  }

  unlockAndStart(mode: 'city' | 'battle' = 'city'): void {
    this.audio.unlock();
    this.unlocked = true;
    this.playBgm(mode);
  }

  playBgm(mode: 'city' | 'battle'): void {
    if (!this.unlocked) return;
    if (this.currentBgm === mode) return;
    this.currentBgm = mode;
    this.audio.playBgm(mode === 'battle' ? 'bgm_battle' : 'bgm_city', {
      loop: true,
      fadeMs: 450,
    });
  }

  playSfx(key: SfxKey, rate = 1.0): void {
    if (!this.unlocked) return;
    this.audio.playSfx(key, {
      rate,
      jitter: key === 'cannon' || key === 'hit' ? 0.1 : 0.04,
      minGapMs: key === 'hit' || key === 'cannon' ? 85 : 40,
    });
  }

  applySettings(settings: GameSettings): void {
    this.audio.setBgmVolume(settings.musicVolume);
    this.audio.setSfxVolume(settings.sfxVolume);
    this.audio.setMuted(settings.muted);
  }

  toggleMute(): boolean {
    return this.audio.toggleMute();
  }

  isMuted(): boolean {
    return this.audio.isMuted();
  }

  dispose(): void {
    this.audio.dispose();
  }
}
