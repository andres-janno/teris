import { describe, expect, it } from 'vitest';
import { batteryText, fuelText, rpmText } from './fleet';

describe('batteryText', () => {
  it('pinge, muidu protsent, muidu kriips; 0 V on päris näit', () => {
    expect(batteryText({ batteryVoltage: 12.421 })).toBe('12,42 V');
    expect(batteryText({ batteryVoltage: 0 })).toBe('0,00 V');
    expect(batteryText({ batteryVoltage: 3.02, batteryPercent: 80 })).toBe('3,02 V');
    expect(batteryText({ batteryPercent: 99 })).toBe('99%');
    expect(batteryText({})).toBe('–');
  });
});

describe('fuelText ja rpmText', () => {
  it('puuduv näit on kriips; pöörded 0 on päris näit', () => {
    expect(fuelText({ fuelLevelPct: 40 })).toBe('40%');
    expect(fuelText({})).toBe('–');
    expect(rpmText({ engineRpm: 1650 })).toBe('1650 p/min');
    expect(rpmText({ engineRpm: 0 })).toBe('0 p/min');
    expect(rpmText({})).toBe('–');
  });
});
