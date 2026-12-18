import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PinManager } from '../../simulation/PinManager';
import { createDefaultPinResolver } from '../../simulation/PinResolver';
import { PartSimulationRegistry } from '../../simulation/parts/PartSimulationRegistry';
import '../../simulation/parts/ChipParts';

vi.mock('../../store/useSimulatorStore', () => ({
  useSimulatorStore: { getState: () => ({ wires: [] }) },
}));

// A grounded common cathode, segments A-F on D2-D7 (PORTD bits 2-7), G and DP unwired.
const SEGMENTS: Record<string, number> = { 'COM.1': -1, A: 2, B: 3, C: 4, D: 5, E: 6, F: 7 };
const ZERO = 0b1111_1100; // A-F on PORTD

function display() {
  const pinManager = new PinManager();
  const trace = (pin: string) => SEGMENTS[pin] ?? null;
  const resolve = (pin: string) =>
    createDefaultPinResolver(
      'display',
      pin,
      {
        components: [],
        boards: [],
        wires: [],
        ownerBoard: null,
        ownerBoardVcc: 5,
        subscribeArduinoPin: (number, callback) => pinManager.onPinChange(number, callback),
        readArduinoPin: (number) => pinManager.getPinState(number),
      },
      (_id, name) => trace(name),
    );
  const element = { digits: 1, values: Array(8).fill(0) };
  const cleanup = PartSimulationRegistry.get('7segment')!.attachEvents!(
    element as unknown as HTMLElement,
    { pinManager } as never,
    trace,
    'display',
    resolve,
  );
  let port = 0;
  return {
    pinManager,
    element,
    cleanup,
    // What the AVR simulator does on a PORTD or DDRD write.
    write(value: number, ddr: number) {
      pinManager.updatePort('PORTD', value, port, undefined, ddr, 0);
      port = value;
      vi.advanceTimersByTime(10);
    },
  };
}

const lit = (values: number[]) => values.slice(0, 6);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('pins that are only pulled up', () => {
  it('light no segment when the sketch writes HIGH without pinMode(OUTPUT)', () => {
    const d = display();
    d.write(ZERO, 0);
    // The level channel is unchanged: the pin still reads HIGH.
    expect(d.pinManager.getPinState(2)).toBe(true);
    expect(lit(d.element.values)).toEqual([0, 0, 0, 0, 0, 0]);
    d.cleanup();
  });

  it('light segments once pinMode(OUTPUT) follows the write', () => {
    const d = display();
    d.write(ZERO, 0);
    d.write(ZERO, ZERO); // DDR changes, PORT does not
    expect(lit(d.element.values)).toEqual([1, 1, 1, 1, 1, 1]);
    d.cleanup();
  });

  it('leave driven outputs as they were', () => {
    const d = display();
    d.write(0b0000_1100, ZERO); // A and B HIGH, the rest LOW
    expect(lit(d.element.values)).toEqual([1, 1, 0, 0, 0, 0]);
    d.write(0b0000_1000, ZERO);
    expect(lit(d.element.values)).toEqual([0, 1, 0, 0, 0, 0]);
    d.cleanup();
  });

  it('dark only the segment whose pin was never set to OUTPUT', () => {
    const d = display();
    d.write(ZERO, ZERO & ~(1 << 7)); // F (D7) missing pinMode
    expect(lit(d.element.values)).toEqual([1, 1, 1, 1, 1, 0]);
    d.cleanup();
  });
});
