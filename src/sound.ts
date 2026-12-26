/// <reference types="vite/client" />
import atata from './sounds/bubu-atata.mp3';
import tatala from './sounds/bubu-tatala.mp3';

// Voice clips are deliberately occasional; typing feedback is a soft, short tone.
export class PetSounds {
  private enabled = true;
  private context?: AudioContext;
  private voice?: HTMLAudioElement;
  private lastVoice = -Infinity;
  private lastKey = -Infinity;

  entrance(): void {
    if (!this.enabled) return;
    const voice = new Audio(tatala);
    voice.volume = 0.32;
    this.voice = voice;
    void voice.play().catch((error: unknown) => console.warn('出场音效播放失败', error));
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.voice) {
      this.voice.pause();
      this.voice.currentTime = 0;
    }
  }

  key(): void {
    const now = performance.now();
    if (!this.enabled || now - this.lastKey < 95) return;
    this.lastKey = now;
    const context = this.context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume().catch(() => {});
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680 + Math.random() * 100, context.currentTime);
    osc.frequency.exponentialRampToValueAtTime(350, context.currentTime + 0.035);
    gain.gain.setValueAtTime(0.025, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.045);
    osc.connect(gain).connect(context.destination);
    osc.start();
    osc.stop(context.currentTime + 0.05);
  }

  speak(kind: 'atata' | 'tatala'): void {
    const now = performance.now();
    if (!this.enabled || now - this.lastVoice < 8000) return;
    this.lastVoice = now;
    if (this.voice) { this.voice.pause(); this.voice.currentTime = 0; }
    const voice = new Audio(kind === 'atata' ? atata : tatala);
    voice.volume = 0.32;
    this.voice = voice;
    void voice.play().catch((error: unknown) => console.warn('音效播放失败', error));
  }
}
