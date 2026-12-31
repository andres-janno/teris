// src/services/fleet.ts
import type { Vehicle, Implement, TelemetryDevice, EnrichedVehicle } from '../types/fleet';

/**
 * Ühendab 3 eraldi registrit täielikuks kaardi ja simulatsiooni vaateks
 */
export function enrichVehicles(
  vehicles: Vehicle[],
  implementsList: Implement[],
  devices: TelemetryDevice[]
): EnrichedVehicle[] {
  return vehicles.map((v) => {
    // Leia paigaldatud telemeetriaseade
    const device = devices.find((d) => d.id === v.assignedDeviceId || d.assignedVehicleId === v.id);
    
    // Leia haagitud tööriist
    const implement = implementsList.find((imp) => imp.id === v.assignedImplementId || imp.assignedVehicleId === v.id);

    // Kui seade on hetkel küljes, kasuta seadme asukohta;
    // kui seade eemaldati, säilita masina viimane teadaolev asukoht enne eemaldamist
    const position = device?.position ?? v.lastKnownPosition;
    const heading = device?.heading ?? 0;
    const speedKmH = device?.speedKmH ?? 0;
    const status = device?.status ?? 'offline';
    const altitude = device?.altitude ?? 68;

    return {
      ...v,
      status,
      position,
      heading,
      speedKmH,
      altitude,
      telemetry: {
        deviceId: device
          ? `${device.model} (${device.connectivityType === 'eye_sensor' ? device.macAddress : device.imei?.slice(-4)})`
          : 'PAIGALDAMATA',
        batteryVoltage: device?.batteryVoltage,
        fuelLevelPct: device?.fuelLevelPct,
        fuelConsumptionLh: device?.fuelConsumptionLh ?? 0,
        engineRpm: device?.engineRpm,
        engineTempC: device?.engineTempC ?? 0,
        engineHours: device?.engineHours ?? 0,
        ignition: device?.ignition ?? false,
        hydraulicActive: device?.hydraulicActive ?? false,
        satelliteCount: device?.satelliteCount ?? 0,
        hdop: device?.hdop ?? 9.9,
        lastUpdate: device?.lastUpdate || v.lastActiveAt || ''
      },
      implement: implement ? {
        id: implement.id,
        name: implement.name,
        type: implement.type,
        workingWidthM: implement.workingWidthM ?? 0, // 0 = määramata
        offsetM: implement.offsetM,
        isActive: implement.isActive ?? (device ? device.hydraulicActive : false)
      } : undefined
    };
  });
}

/** Kütusetase tekstina; näidu puudumisel kriips. */
export function fuelText(d: { fuelLevelPct?: number }): string {
  return d.fuelLevelPct != null ? `${Math.round(d.fuelLevelPct)}%` : '–';
}

/** Mootori pöörded tekstina: 0 on päris näit (mootor seisab), näidu puudumisel kriips. */
export function rpmText(d: { engineRpm?: number }): string {
  return d.engineRpm != null ? `${Math.round(d.engineRpm)} p/min` : '–';
}

/** Aku näit tekstina: pinge, selle puudumisel tase protsentides, näidu puudumisel kriips. */
export function batteryText(d: { batteryVoltage?: number; batteryPercent?: number }): string {
  const fmt = (n: number, digits: number) => n.toLocaleString('et-EE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (d.batteryVoltage != null) return `${fmt(d.batteryVoltage, 2)} V`;
  if (d.batteryPercent != null) return `${fmt(d.batteryPercent, 0)}%`;
  return '–';
}
