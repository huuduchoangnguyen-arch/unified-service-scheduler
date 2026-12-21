import {
  Appointment,
  Customer,
  Dealership,
  QualificationType,
  ServiceBay,
  ServiceType,
  Technician,
  Vehicle,
  VehicleType,
} from '../contracts/entities';
import {
  addCalendarDays,
  formatUtcToLocalDate,
  getDayOfWeek,
  localDateTimeToUtcMs,
} from '../scheduling-engine/timezone-utils';

export interface SeedDataset {
  readonly customers: readonly Customer[];
  readonly vehicleTypes: readonly VehicleType[];
  readonly qualificationTypes: readonly QualificationType[];
  readonly dealerships: readonly Dealership[];
  readonly vehicles: readonly Vehicle[];
  readonly serviceTypes: readonly ServiceType[];
  readonly serviceBays: readonly ServiceBay[];
  readonly technicians: readonly Technician[];
  readonly appointments: readonly Appointment[];
}

function findNthWeekdayOffset(baseLocalDate: string, weekdayCount: number): string {
  const direction = weekdayCount >= 0 ? 1 : -1;
  let remaining = Math.abs(weekdayCount);
  let cursor = baseLocalDate;

  while (remaining > 0) {
    cursor = addCalendarDays(cursor, direction);
    const dow = getDayOfWeek(cursor);
    if (dow !== 'sat' && dow !== 'sun') {
      remaining -= 1;
    }
  }
  return cursor;
}

function makeUtcWindow(
  localDate: string,
  hour: number,
  minute: number,
  durationMinutes: number,
  bufferMinutes: number,
  timezone: string,
): { startTime: string; endTime: string; blockedUntil: string } {
  const startMs = localDateTimeToUtcMs(localDate, hour, minute, timezone);
  const endMs = startMs + durationMinutes * 60_000;
  const blockedMs = endMs + bufferMinutes * 60_000;
  return {
    startTime: new Date(startMs).toISOString(),
    endTime: new Date(endMs).toISOString(),
    blockedUntil: new Date(blockedMs).toISOString(),
  };
}

export function createSeedDataset(referenceNow: Date = new Date()): SeedDataset {
  const customers: Customer[] = [
    {
      id: 'cust_001',
      fullName: 'Alex Nguyen',
      email: 'alex.nguyen@example.com',
      phone: '+44 7700 900101',
    },
    {
      id: 'cust_002',
      fullName: 'Priya Patel',
      email: 'priya.patel@example.com',
      phone: '+44 7700 900202',
    },
    // Background / other unknown users (anonymized on the weekly schedule grid)
    {
      id: 'cust_003',
      fullName: 'Marcus Vance',
      email: 'marcus.vance@example.com',
      phone: '+44 7700 900303',
    },
    {
      id: 'cust_004',
      fullName: 'Elena Rostova',
      email: 'elena.rostova@example.com',
      phone: '+44 7700 900404',
    },
    {
      id: 'cust_005',
      fullName: 'Daniel Okafor',
      email: 'daniel.okafor@example.com',
      phone: '+44 7700 900505',
    },
  ];

  const vehicleTypes: VehicleType[] = [
    { id: 'vt_ice', code: 'ICE', name: 'Internal Combustion Engine' },
    { id: 'vt_hybrid', code: 'HYBRID', name: 'Hybrid Electric Vehicle' },
    { id: 'vt_ev', code: 'EV', name: 'Electric Vehicle' },
  ];

  const qualificationTypes: QualificationType[] = [
    {
      id: 'qual_general',
      code: 'GENERAL_MAINT',
      name: 'General Maintenance',
      description: 'Routine scheduled servicing, fluids, and multi-point inspection.',
    },
    {
      id: 'qual_ev_hv',
      code: 'EV_HIGH_VOLTAGE',
      name: 'High-Voltage EV Certified',
      description: 'Certified to diagnose and service high-voltage traction battery systems.',
    },
    {
      id: 'qual_engine_diag',
      code: 'ENGINE_DIAG',
      name: 'Powertrain Diagnostics',
      description: 'Advanced combustion and hybrid powertrain diagnostic certification.',
    },
    {
      id: 'qual_brake_tire',
      code: 'BRAKE_TIRE',
      name: 'Brake & Tire Specialist',
      description: 'Brake hydraulic, regenerative braking, and tire/wheel balancing specialist.',
    },
  ];

  const dealerships: Dealership[] = [
    {
      id: 'dlr_london_west',
      name: 'Keyloop West London',
      address: '140 Great West Rd, Brentford, London TW8 9BW',
      timezone: 'Europe/London',
      slotGranularityMinutes: 30,
      turnaroundBufferMinutes: 15,
    },
    {
      id: 'dlr_manchester_central',
      name: 'Keyloop Manchester Central',
      address: '45 Deansgate, Manchester M3 2AY',
      timezone: 'Europe/London',
      slotGranularityMinutes: 30,
      turnaroundBufferMinutes: 15,
    },
    {
      id: 'dlr_nyc_midtown',
      name: 'Keyloop Midtown Manhattan',
      address: '620 11th Ave, New York, NY 10036',
      timezone: 'America/New_York',
      slotGranularityMinutes: 30,
      turnaroundBufferMinutes: 15,
    },
  ];

  const vehicles: Vehicle[] = [
    // Default demo customer (Alex): EV (purchasedAt West London), ICE (Manchester), Hybrid (null)
    {
      id: 'veh_ev_101',
      customerId: 'cust_001',
      vehicleTypeId: 'vt_ev',
      purchasedAtDealershipId: 'dlr_london_west',
      vin: 'KM8K33AG8RU000101',
      make: 'Hyundai',
      model: 'IONIQ 5',
      year: 2024,
      licensePlate: 'LD24 EVX',
    },
    {
      id: 'veh_ice_102',
      customerId: 'cust_001',
      vehicleTypeId: 'vt_ice',
      purchasedAtDealershipId: 'dlr_manchester_central',
      vin: 'WBA5R1C05LFH00102',
      make: 'BMW',
      model: '320i M Sport',
      year: 2022,
      licensePlate: 'MC22 BMW',
    },
    {
      id: 'veh_hybrid_103',
      customerId: 'cust_001',
      vehicleTypeId: 'vt_hybrid',
      purchasedAtDealershipId: null,
      vin: 'JTMWRREV3PD000103',
      make: 'Toyota',
      model: 'RAV4 Hybrid',
      year: 2023,
      licensePlate: 'HY23 RAV',
    },
    // Second demo customer (Priya — 0 appointments for empty state testing)
    {
      id: 'veh_ev_201',
      customerId: 'cust_002',
      vehicleTypeId: 'vt_ev',
      purchasedAtDealershipId: null,
      vin: '5YJ3E1EA1SF000201',
      make: 'Tesla',
      model: 'Model 3 Long Range',
      year: 2025,
      licensePlate: 'EV25 TSL',
    },
    {
      id: 'veh_ice_202',
      customerId: 'cust_002',
      vehicleTypeId: 'vt_ice',
      purchasedAtDealershipId: 'dlr_london_west',
      vin: 'WF0NXXGCHNMB00202',
      make: 'Ford',
      model: 'Focus ST-Line',
      year: 2021,
      licensePlate: 'LN21 FRD',
    },
    // Background / other unknown users' vehicles
    {
      id: 'veh_ev_301',
      customerId: 'cust_003',
      vehicleTypeId: 'vt_ev',
      purchasedAtDealershipId: 'dlr_london_west',
      vin: 'YV4ED3GM4R2000301',
      make: 'Polestar',
      model: '2 Dual Motor',
      year: 2024,
      licensePlate: 'PS24 EVK',
    },
    {
      id: 'veh_ev_401',
      customerId: 'cust_004',
      vehicleTypeId: 'vt_ev',
      purchasedAtDealershipId: 'dlr_london_west',
      vin: 'WA1LAAFZ1RP000401',
      make: 'Audi',
      model: 'Q4 e-tron',
      year: 2024,
      licensePlate: 'AU24 QET',
    },
    {
      id: 'veh_ice_402',
      customerId: 'cust_004',
      vehicleTypeId: 'vt_ice',
      purchasedAtDealershipId: 'dlr_london_west',
      vin: 'WVWZZZCDZPW000402',
      make: 'Volkswagen',
      model: 'Golf GTI',
      year: 2023,
      licensePlate: 'VW23 GTI',
    },
    {
      id: 'veh_hybrid_501',
      customerId: 'cust_005',
      vehicleTypeId: 'vt_hybrid',
      purchasedAtDealershipId: 'dlr_london_west',
      vin: 'YV4H60RM5R1000501',
      make: 'Volvo',
      model: 'XC60 Recharge',
      year: 2024,
      licensePlate: 'VL24 HYB',
    },
    {
      id: 'veh_ice_502',
      customerId: 'cust_005',
      vehicleTypeId: 'vt_ice',
      purchasedAtDealershipId: 'dlr_manchester_central',
      vin: 'W1K2060431R000502',
      make: 'Mercedes-Benz',
      model: 'C200 AMG Line',
      year: 2022,
      licensePlate: 'MB22 AMG',
    },
  ];

  const serviceTypes: ServiceType[] = [
    {
      id: 'svc_hv_battery_check',
      name: 'High-Voltage Battery Check',
      description: 'Cell-level voltage balance diagnostics, thermal coolant check, and BMS update.',
      durationMinutes: 60,
      compatibleVehicleTypes: ['vt_ev', 'vt_hybrid'],
      requiredQualifications: ['qual_ev_hv'],
    },
    {
      id: 'svc_oil_change',
      name: 'Synthetic Oil & Filter Change',
      description: 'Full synthetic oil replacement, OEM oil filter, and fluid top-up.',
      durationMinutes: 45,
      compatibleVehicleTypes: ['vt_ice', 'vt_hybrid'],
      requiredQualifications: ['qual_general'],
    },
    {
      id: 'svc_tire_rotation',
      name: 'Tire Rotation & Balancing',
      description: 'Four-wheel rotation, tread depth inspection, TPMS calibration, and balancing.',
      durationMinutes: 30,
      compatibleVehicleTypes: ['vt_ice', 'vt_hybrid', 'vt_ev'],
      requiredQualifications: ['qual_brake_tire'],
    },
    {
      id: 'svc_brake_inspection',
      name: 'Comprehensive Brake Service',
      description: 'Pad/rotor wear measurement, caliper lubrication, and brake fluid moisture check.',
      durationMinutes: 60,
      compatibleVehicleTypes: ['vt_ice', 'vt_hybrid', 'vt_ev'],
      requiredQualifications: ['qual_general', 'qual_brake_tire'],
    },
    {
      id: 'svc_engine_tuneup',
      name: 'Powertrain Diagnostic & Tune-Up',
      description: 'OBD-II deep scan, spark plug/ignition check, and fuel injection inspection.',
      durationMinutes: 90,
      compatibleVehicleTypes: ['vt_ice', 'vt_hybrid'],
      requiredQualifications: ['qual_engine_diag'],
    },
  ];

  const serviceBays: ServiceBay[] = [
    // Keyloop West London
    {
      id: 'bay_ev_north',
      dealershipId: 'dlr_london_west',
      name: 'EV Diagnostic Bay - North',
      maxConcurrentVehicles: 2,
      operatingHours: {
        mon: { open: '08:00', close: '17:00' },
        tue: { open: '08:00', close: '17:00' },
        wed: { open: '08:00', close: '17:00' },
        thu: { open: '08:00', close: '17:00' },
        fri: { open: '08:00', close: '17:00' },
        sat: null,
        sun: null,
      },
      isActive: true,
    },
    {
      id: 'bay_ev_hub_central',
      dealershipId: 'dlr_london_west',
      name: 'EV Multi-Stall Hub - Central',
      maxConcurrentVehicles: 3,
      operatingHours: {
        mon: { open: '08:00', close: '17:30' },
        tue: { open: '08:00', close: '17:30' },
        wed: { open: '08:00', close: '17:30' },
        thu: { open: '08:00', close: '17:30' },
        fri: { open: '08:00', close: '17:30' },
        sat: { open: '09:00', close: '14:00' },
        sun: null,
      },
      isActive: true,
    },
    {
      id: 'bay_express_west',
      dealershipId: 'dlr_london_west',
      name: 'Express Maintenance Bay - West',
      maxConcurrentVehicles: 3,
      operatingHours: {
        mon: { open: '07:30', close: '18:00' },
        tue: { open: '07:30', close: '18:00' },
        wed: { open: '07:30', close: '18:00' },
        thu: { open: '07:30', close: '18:00' },
        fri: { open: '07:30', close: '18:00' },
        sat: { open: '08:00', close: '14:00' },
        sun: null,
      },
      isActive: true,
    },
    {
      id: 'bay_precision_south',
      dealershipId: 'dlr_london_west',
      name: 'Precision Lift Bay - South',
      maxConcurrentVehicles: 1,
      operatingHours: {
        mon: { open: '08:30', close: '16:30' },
        tue: { open: '08:30', close: '16:30' },
        wed: { open: '08:30', close: '16:30' },
        thu: { open: '08:30', close: '16:30' },
        fri: { open: '08:30', close: '16:30' },
        sat: null,
        sun: null,
      },
      isActive: true,
    },
    // Keyloop Manchester Central
    {
      id: 'bay_mcr_main',
      dealershipId: 'dlr_manchester_central',
      name: 'Main Service Zone - Central',
      maxConcurrentVehicles: 2,
      operatingHours: {
        mon: { open: '08:00', close: '17:30' },
        tue: { open: '08:00', close: '17:30' },
        wed: { open: '08:00', close: '17:30' },
        thu: { open: '08:00', close: '17:30' },
        fri: { open: '08:00', close: '17:30' },
        sat: { open: '09:00', close: '13:00' },
        sun: null,
      },
      isActive: true,
    },
    {
      id: 'bay_mcr_multi_west',
      dealershipId: 'dlr_manchester_central',
      name: 'Multi-Vehicle Express Zone - West',
      maxConcurrentVehicles: 3,
      operatingHours: {
        mon: { open: '08:00', close: '17:00' },
        tue: { open: '08:00', close: '17:00' },
        wed: { open: '08:00', close: '17:00' },
        thu: { open: '08:00', close: '17:00' },
        fri: { open: '08:00', close: '17:00' },
        sat: { open: '09:00', close: '14:00' },
        sun: null,
      },
      isActive: true,
    },
    {
      id: 'bay_mcr_ev',
      dealershipId: 'dlr_manchester_central',
      name: 'EV Rapid Bay - East',
      maxConcurrentVehicles: 1,
      operatingHours: {
        mon: { open: '08:30', close: '17:00' },
        tue: { open: '08:30', close: '17:00' },
        wed: { open: '08:30', close: '17:00' },
        thu: { open: '08:30', close: '17:00' },
        fri: { open: '08:30', close: '17:00' },
        sat: null,
        sun: null,
      },
      isActive: true,
    },
    // Keyloop Midtown Manhattan (America/New_York)
    {
      id: 'bay_nyc_express',
      dealershipId: 'dlr_nyc_midtown',
      name: 'Midtown Express Bay - Floor 1',
      maxConcurrentVehicles: 2,
      operatingHours: {
        mon: { open: '08:00', close: '18:00' },
        tue: { open: '08:00', close: '18:00' },
        wed: { open: '08:00', close: '18:00' },
        thu: { open: '08:00', close: '18:00' },
        fri: { open: '08:00', close: '18:00' },
        sat: { open: '09:00', close: '15:00' },
        sun: null,
      },
      isActive: true,
    },
  ];

  const technicians: Technician[] = [
    // West London - EV Diagnostic Bay - North (2 EV techs, max 2 concurrent cars)
    {
      id: 'tech_sarah_04',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_ev_north',
      fullName: 'Sarah Jenkins',
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    {
      id: 'tech_liam_02',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_ev_north',
      fullName: "Liam O'Connor",
      qualifications: ['qual_ev_hv', 'qual_brake_tire'],
      isActive: true,
    },
    // West London - EV Multi-Stall Hub - Central (3 EV techs, max 3 concurrent cars)
    {
      id: 'tech_nina_13',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_ev_hub_central',
      fullName: 'Nina Kovacs',
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    {
      id: 'tech_raj_14',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_ev_hub_central',
      fullName: 'Raj Mehta',
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    {
      id: 'tech_lucas_15',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_ev_hub_central',
      fullName: 'Lucas Fernandez',
      qualifications: ['qual_ev_hv', 'qual_brake_tire'],
      isActive: true,
    },
    // West London - Express Maintenance Bay - West (0 EV-certified techs -> disabled for HV Battery Check!)
    {
      id: 'tech_david_05',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_express_west',
      fullName: 'David Chen',
      qualifications: ['qual_general', 'qual_brake_tire', 'qual_engine_diag'],
      isActive: true,
    },
    {
      id: 'tech_maya_06',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_express_west',
      fullName: 'Maya Brooks',
      qualifications: ['qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    {
      id: 'tech_ben_16',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_express_west',
      fullName: 'Ben Carter',
      qualifications: ['qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    // West London - Precision Lift Bay - South (1 master tech, max 1 concurrent car)
    {
      id: 'tech_oliver_07',
      dealershipId: 'dlr_london_west',
      serviceBayId: 'bay_precision_south',
      fullName: 'Oliver Grant',
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire', 'qual_engine_diag'],
      isActive: true,
    },
    // Manchester Central - Main Service Zone (max 2 concurrent cars)
    {
      id: 'tech_hannah_08',
      dealershipId: 'dlr_manchester_central',
      serviceBayId: 'bay_mcr_main',
      fullName: 'Hannah Reed',
      qualifications: ['qual_general', 'qual_brake_tire', 'qual_engine_diag'],
      isActive: true,
    },
    {
      id: 'tech_tom_09',
      dealershipId: 'dlr_manchester_central',
      serviceBayId: 'bay_mcr_main',
      fullName: 'Tom Baker',
      qualifications: ['qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    // Manchester Central - Multi-Vehicle Express Zone - West (max 3 concurrent cars)
    {
      id: 'tech_grace_17',
      dealershipId: 'dlr_manchester_central',
      serviceBayId: 'bay_mcr_multi_west',
      fullName: 'Grace Walsh',
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    {
      id: 'tech_omar_18',
      dealershipId: 'dlr_manchester_central',
      serviceBayId: 'bay_mcr_multi_west',
      fullName: 'Omar Siddiqui',
      qualifications: ['qual_general', 'qual_brake_tire', 'qual_engine_diag'],
      isActive: true,
    },
    {
      id: 'tech_fiona_19',
      dealershipId: 'dlr_manchester_central',
      serviceBayId: 'bay_mcr_multi_west',
      fullName: 'Fiona Kelly',
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    // Manchester Central - EV Rapid Bay - East (max 1 concurrent car)
    {
      id: 'tech_chloe_10',
      dealershipId: 'dlr_manchester_central',
      serviceBayId: 'bay_mcr_ev',
      fullName: 'Chloe Foster',
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    // Midtown Manhattan (max 2 concurrent cars)
    {
      id: 'tech_jordan_11',
      dealershipId: 'dlr_nyc_midtown',
      serviceBayId: 'bay_nyc_express',
      fullName: 'Jordan Rivera',
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire'],
      isActive: true,
    },
    {
      id: 'tech_samira_12',
      dealershipId: 'dlr_nyc_midtown',
      serviceBayId: 'bay_nyc_express',
      fullName: 'Samira Al-Mansoor',
      qualifications: ['qual_general', 'qual_engine_diag', 'qual_brake_tire'],
      isActive: true,
    },
  ];

  // Build deterministic appointments relative to referenceNow in Europe/London
  const londonToday = formatUtcToLocalDate(referenceNow, 'Europe/London');
  const nextWeekday1 = findNthWeekdayOffset(londonToday, 1);
  const nextWeekday2 = findNthWeekdayOffset(londonToday, 2);
  const nextWeekday3 = findNthWeekdayOffset(londonToday, 3);
  const pastWeekday5 = findNthWeekdayOffset(londonToday, -5);
  const createdAt = new Date(referenceNow.getTime() - 24 * 60 * 60_000).toISOString();

  const appointments: Appointment[] = [
    // --- Alex's (cust_001) seeded appointments (2 upcoming + 1 past) ---
    {
      id: 'apt_seed_own_01',
      customerId: 'cust_001',
      vehicleId: 'veh_ev_101',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_sarah_04',
      ...makeUtcWindow(nextWeekday1, 11, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_own_02',
      customerId: 'cust_001',
      vehicleId: 'veh_ice_102',
      dealershipId: 'dlr_manchester_central',
      serviceTypeId: 'svc_oil_change',
      serviceBayId: 'bay_mcr_main',
      technicianId: 'tech_hannah_08',
      ...makeUtcWindow(nextWeekday3, 10, 0, 45, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_past_01',
      customerId: 'cust_001',
      vehicleId: 'veh_ice_102',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_tire_rotation',
      serviceBayId: 'bay_express_west',
      technicianId: 'tech_maya_06',
      ...makeUtcWindow(pastWeekday5, 9, 0, 30, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt: new Date(referenceNow.getTime() - 10 * 24 * 60 * 60_000).toISOString(),
    },

    // --- bay_ev_north (max 2 concurrent cars): partial & intersecting unknown-user bookings ---
    // 1/2 stall occupied at 09:00-10:15 (leaves 1 stall open for Sarah Jenkins)
    {
      id: 'apt_seed_other_01',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_liam_02',
      ...makeUtcWindow(nextWeekday1, 9, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    // Intersecting unknown-user pair on nextWeekday1 afternoon (14:00-15:15 & 14:30-15:45 -> 2/2 full)
    {
      id: 'apt_seed_other_03',
      customerId: 'cust_004',
      vehicleId: 'veh_ev_401',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_liam_02',
      ...makeUtcWindow(nextWeekday1, 14, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_other_04',
      customerId: 'cust_005',
      vehicleId: 'veh_hybrid_501',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_sarah_04',
      ...makeUtcWindow(nextWeekday1, 14, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    // Intersecting unknown-user pair on nextWeekday2 morning (09:30-10:45 & 10:00-11:15)
    {
      id: 'apt_seed_other_05',
      customerId: 'cust_004',
      vehicleId: 'veh_ev_401',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_liam_02',
      ...makeUtcWindow(nextWeekday2, 9, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_other_06',
      customerId: 'cust_005',
      vehicleId: 'veh_hybrid_501',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_sarah_04',
      ...makeUtcWindow(nextWeekday2, 10, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    // Sarah Jenkins unavailable on nextWeekday2 afternoon (14:00-15:15)
    {
      id: 'apt_seed_other_02',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_sarah_04',
      ...makeUtcWindow(nextWeekday2, 14, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },

    // --- bay_ev_hub_central (max 3 concurrent cars): 2-way partial & 3-way full intersections ---
    // nextWeekday1 morning: 2 intersecting unknown-user bookings (09:00-10:15 & 09:30-10:45) -> 1/3 stall remains open for Nina Kovacs!
    {
      id: 'apt_seed_hub_01',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_hub_central',
      technicianId: 'tech_raj_14',
      ...makeUtcWindow(nextWeekday1, 9, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_hub_02',
      customerId: 'cust_004',
      vehicleId: 'veh_ev_401',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_hub_central',
      technicianId: 'tech_lucas_15',
      ...makeUtcWindow(nextWeekday1, 9, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    // nextWeekday1 afternoon: 3 intersecting unknown-user bookings reaching full 3/3 bay capacity
    {
      id: 'apt_seed_hub_03',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_hub_central',
      technicianId: 'tech_raj_14',
      ...makeUtcWindow(nextWeekday1, 13, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_hub_04',
      customerId: 'cust_004',
      vehicleId: 'veh_ev_401',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_hub_central',
      technicianId: 'tech_lucas_15',
      ...makeUtcWindow(nextWeekday1, 13, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_hub_05',
      customerId: 'cust_005',
      vehicleId: 'veh_hybrid_501',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_hub_central',
      technicianId: 'tech_nina_13',
      ...makeUtcWindow(nextWeekday1, 13, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    // nextWeekday2 staggered intersecting chain across Raj & Lucas (Nina remains free with 1/3 capacity)
    {
      id: 'apt_seed_hub_06',
      customerId: 'cust_004',
      vehicleId: 'veh_ev_401',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_hub_central',
      technicianId: 'tech_raj_14',
      ...makeUtcWindow(nextWeekday2, 10, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_hub_07',
      customerId: 'cust_005',
      vehicleId: 'veh_hybrid_501',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_hub_central',
      technicianId: 'tech_lucas_15',
      ...makeUtcWindow(nextWeekday2, 10, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_hub_08',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_hub_central',
      technicianId: 'tech_raj_14',
      ...makeUtcWindow(nextWeekday2, 11, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },

    // --- bay_express_west (max 3 concurrent cars): intersecting ICE/Hybrid/Tire bookings ---
    // nextWeekday1 morning: overlapping & touching bookings demonstrating sweep-line peak concurrency
    {
      id: 'apt_seed_exp_01',
      customerId: 'cust_004',
      vehicleId: 'veh_ice_402',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_oil_change',
      serviceBayId: 'bay_express_west',
      technicianId: 'tech_david_05',
      ...makeUtcWindow(nextWeekday1, 9, 0, 45, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_exp_02',
      customerId: 'cust_005',
      vehicleId: 'veh_hybrid_501',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_brake_inspection',
      serviceBayId: 'bay_express_west',
      technicianId: 'tech_maya_06',
      ...makeUtcWindow(nextWeekday1, 9, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_exp_03',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_tire_rotation',
      serviceBayId: 'bay_express_west',
      technicianId: 'tech_ben_16',
      ...makeUtcWindow(nextWeekday1, 10, 0, 30, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    // nextWeekday2 afternoon: 3-way full-capacity intersection (13:00-14:45, 13:30-14:45, 14:00-14:45)
    {
      id: 'apt_seed_exp_04',
      customerId: 'cust_004',
      vehicleId: 'veh_ice_402',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_engine_tuneup',
      serviceBayId: 'bay_express_west',
      technicianId: 'tech_david_05',
      ...makeUtcWindow(nextWeekday2, 13, 0, 90, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_exp_05',
      customerId: 'cust_005',
      vehicleId: 'veh_hybrid_501',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_brake_inspection',
      serviceBayId: 'bay_express_west',
      technicianId: 'tech_maya_06',
      ...makeUtcWindow(nextWeekday2, 13, 30, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_exp_06',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_tire_rotation',
      serviceBayId: 'bay_express_west',
      technicianId: 'tech_ben_16',
      ...makeUtcWindow(nextWeekday2, 14, 0, 30, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },

    // --- bay_mcr_multi_west (max 3 concurrent cars, Manchester): intersecting unknown-user bookings ---
    {
      id: 'apt_seed_mcr_01',
      customerId: 'cust_004',
      vehicleId: 'veh_ev_401',
      dealershipId: 'dlr_manchester_central',
      serviceTypeId: 'svc_brake_inspection',
      serviceBayId: 'bay_mcr_multi_west',
      technicianId: 'tech_grace_17',
      ...makeUtcWindow(nextWeekday1, 10, 0, 60, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_mcr_02',
      customerId: 'cust_005',
      vehicleId: 'veh_ice_502',
      dealershipId: 'dlr_manchester_central',
      serviceTypeId: 'svc_oil_change',
      serviceBayId: 'bay_mcr_multi_west',
      technicianId: 'tech_omar_18',
      ...makeUtcWindow(nextWeekday1, 10, 30, 45, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },

    // --- bay_precision_south (max 1 car, 08:30-16:30): open day completely full (NO_SLOTS_AVAILABLE) on nextWeekday1 ---
    {
      id: 'apt_seed_full_day_01',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_precision_south',
      technicianId: 'tech_oliver_07',
      ...makeUtcWindow(nextWeekday1, 8, 30, 90, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_full_day_02',
      customerId: 'cust_004',
      vehicleId: 'veh_ice_402',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_engine_tuneup',
      serviceBayId: 'bay_precision_south',
      technicianId: 'tech_oliver_07',
      ...makeUtcWindow(nextWeekday1, 10, 30, 90, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_full_day_03',
      customerId: 'cust_005',
      vehicleId: 'veh_hybrid_501',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_engine_tuneup',
      serviceBayId: 'bay_precision_south',
      technicianId: 'tech_oliver_07',
      ...makeUtcWindow(nextWeekday1, 12, 30, 90, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_full_day_04',
      customerId: 'cust_003',
      vehicleId: 'veh_ev_301',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_brake_inspection',
      serviceBayId: 'bay_precision_south',
      technicianId: 'tech_oliver_07',
      ...makeUtcWindow(nextWeekday1, 14, 30, 90, 15, 'Europe/London'),
      status: 'CONFIRMED',
      createdAt,
    },

    // --- bay_nyc_express (America/New_York, max 2 cars): intersecting unknown-user bookings for multi-timezone manual testing ---
    {
      id: 'apt_seed_nyc_01',
      customerId: 'cust_004',
      vehicleId: 'veh_ev_401',
      dealershipId: 'dlr_nyc_midtown',
      serviceTypeId: 'svc_brake_inspection',
      serviceBayId: 'bay_nyc_express',
      technicianId: 'tech_samira_12',
      ...makeUtcWindow(nextWeekday1, 9, 0, 60, 15, 'America/New_York'),
      status: 'CONFIRMED',
      createdAt,
    },
    {
      id: 'apt_seed_nyc_02',
      customerId: 'cust_005',
      vehicleId: 'veh_hybrid_501',
      dealershipId: 'dlr_nyc_midtown',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_nyc_express',
      technicianId: 'tech_jordan_11',
      ...makeUtcWindow(nextWeekday1, 13, 0, 60, 15, 'America/New_York'),
      status: 'CONFIRMED',
      createdAt,
    },
  ];

  return {
    customers,
    vehicleTypes,
    qualificationTypes,
    dealerships,
    vehicles,
    serviceTypes,
    serviceBays,
    technicians,
    appointments,
  };
}
