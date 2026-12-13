// Keep phase across fractional refresh intervals (e.g. 90 Hz), without
// scheduling catch-up frames after a stall. New presses bypass the gate.
export class MotionCadence {
  private next = 0;

  reset(): void {
    this.next = 0;
  }

  due(time: number, lowPower: boolean): boolean {
    const interval = 1000 / (lowPower ? 30 : 60);
    // Allow for quantized WebKit timestamps and normal vsync jitter.
    if (time + 2 < this.next) return false;
    this.next = (this.next && time - this.next < interval ? this.next : time) + interval;
    return true;
  }
}

export function idleInterval(normalMs: number, sleeping: boolean, lowPower: boolean): number {
  if (sleeping) return lowPower ? 125 : 67;
  return lowPower ? 67 : normalMs;
}
