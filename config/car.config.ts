/**
 * ÚNICO archivo de parámetros del coche.
 *
 * Referencia: chasis moderno con halo y DRS, V10 atmosférico de 3,0 l sin
 * híbrido, ~950 CV, corte a 19.000 rpm, 720 kg con piloto, tracción trasera,
 * batalla 3,6 m, 8 marchas.
 *
 * Ejes del coche: +Z adelante, +Y arriba, +X izquierda. Origen = centro de masas.
 * Unidades SI (m, kg, s, N, N·m, rad) salvo que se indique.
 */

export type CompoundId = 'soft' | 'medium' | 'hard';
export type MaterialId = 'asphalt' | 'curb' | 'grass' | 'gravel';

export const carConfig = {
  // ── Masa e inercia ────────────────────────────────────────────────────────
  mass: 720,
  /** Inercia del chasis en ejes del coche: X (cabeceo), Y (guiñada), Z (balanceo). */
  inertia: { pitch: 1100, yaw: 1150, roll: 280 },
  /** Altura del centro de masas sobre el suelo, parado. */
  cgHeight: 0.28,
  /** Fracción del peso sobre el eje delantero, parado. */
  frontWeight: 0.45,
  wheelbase: 3.6,
  trackFront: 1.6,
  trackRear: 1.55,

  // ── Dimensiones generales (para modelo y colisiones) ─────────────────────
  dimensions: { length: 5.5, width: 2.0, height: 0.95 },

  // ── Suspensión (rueda sin masa: muelle + neumático en serie) ─────────────
  suspension: {
    front: { stiffness: 180_000, damping: 8_000, antiRoll: 30_000 },
    rear: { stiffness: 170_000, damping: 7_500, antiRoll: 55_000 },
    /** Longitud libre del muelle sobre la posición de rueda en vacío. */
    freeLength: 0.1,
    /** Compresión al tope; a partir de aquí actúa el tope de goma. */
    maxCompression: 0.07,
    bumpStopStiffness: 2_000_000,
  },

  // ── Ruedas y neumáticos ───────────────────────────────────────────────────
  wheel: {
    /** 18" de llanta, ~720 mm de diámetro exterior. */
    radius: 0.36,
    /** Anchos de banda de rodadura: el trasero es más ancho. */
    widthFront: 0.305,
    widthRear: 0.405,
    inertiaFront: 1.0,
    inertiaRear: 1.3,
  },
  tyre: {
    /** μ pico con la carga de referencia (compuesto medio, temperatura óptima). */
    mu: 1.85,
    /**
     * Carga vertical de referencia por rueda (N) para el neumático delantero.
     * El trasero la escala por su anchura: a igual carga trabaja con menos
     * presión de contacto y conserva más μ (sensibilidad a la carga).
     */
    refLoad: 1800,
    /** Fuerza pico ∝ carga^loadExponent: <1 ⇒ el μ cae con la carga. */
    loadExponent: 0.85,
    /** Deslizamiento longitudinal en el pico. */
    peakSlipRatio: 0.1,
    /** Ángulo de deriva en el pico (rad) ≈ 6°. */
    peakSlipAngle: 0.105,
    /** Factor de forma Pacejka (C). Con C = 1,4 el deslizamiento puro conserva ~81 % del pico. */
    shape: 1.4,
    /** Velocidad mínima de los denominadores de deslizamiento (m/s). */
    lowSpeed: 4,
    rollingResistance: 0.015,
    thermal: {
      ambient: 25,
      /** Fracción de la potencia de deslizamiento que se queda en la goma (el resto va al asfalto). */
      heatFraction: 0.7,
      /**
       * Fracción de la energía de rodadura (histéresis de la carcasa, Crr·Fz·v)
       * que llega a la capa que representa esta temperatura.
       */
      hysteresisFraction: 0.5,
      /** Capacidad térmica efectiva de la superficie (J/K). */
      heatCapacity: 9_000,
      /**
       * Enfriamiento: h = base + perSpeed·v (W/K). Calibrado para que a ritmo
       * de carrera el medio se estabilice en su ventana (≈100 °C), a ritmo
       * lento quede frío (≈80 °C) y en recta larga apenas cambie.
       * Test: tests/track/tyre-temp.test.ts.
       */
      coolBase: 12,
      coolPerSpeed: 0.7,
    },
  },
  compounds: {
    soft: { grip: 1.03, optimalTemp: 95, window: 12, wearRate: 1.6, color: '#e3262f' },
    medium: { grip: 1.0, optimalTemp: 100, window: 14, wearRate: 1.0, color: '#f2c230' },
    hard: { grip: 0.97, optimalTemp: 108, window: 16, wearRate: 0.6, color: '#eeeeee' },
  } satisfies Record<CompoundId, { grip: number; optimalTemp: number; window: number; wearRate: number; color: string }>,
  /** Energía de deslizamiento (J) que gasta el 100 % del neumático medio. */
  wearEnergy: 4.0e8,

  // ── Superficies ───────────────────────────────────────────────────────────
  surfaces: {
    asphalt: { grip: 1.0, rolling: 0, bump: 0 },
    curb: { grip: 0.9, rolling: 0.01, bump: 0.006 },
    grass: { grip: 0.55, rolling: 0.06, bump: 0.01 },
    gravel: { grip: 0.45, rolling: 0.35, bump: 0.015 },
  } satisfies Record<MaterialId, { grip: number; rolling: number; bump: number }>,

  // ── Aerodinámica ──────────────────────────────────────────────────────────
  aero: {
    airDensity: 1.225,
    /** Cd·A con DRS cerrado (m²). */
    dragArea: 1.18,
    /** Cl·A total (m²). */
    liftArea: 4.5,
    /** Reparto de carga sobre el eje delantero. */
    frontShare: 0.45,
    /** Altura de aplicación de la resistencia sobre el CdM. */
    dragHeight: 0.1,
    drs: { dragAreaDelta: -0.13, rearLiftDelta: -0.55, openTime: 0.25 },
    slipstream: {
      /** Longitud del rebufo detrás del coche (m). */
      length: 60,
      /** Semiancho del cono a la distancia máxima (m). */
      halfWidth: 3.0,
      /** Reducción máxima de la resistencia pegado al coche de delante. */
      maxDragReduction: 0.3,
      /** Pérdida máxima de carga (aire sucio). */
      maxDownforceLoss: 0.25,
    },
  },

  // ── Motor V10 ─────────────────────────────────────────────────────────────
  engine: {
    idleRpm: 4500,
    limiterRpm: 19000,
    /** Curva de par a plena carga (rpm, N·m): floja abajo y explosiva arriba. */
    torqueCurve: [
      [0, 150], [4000, 180], [6000, 215], [8000, 250], [10000, 285], [12000, 330],
      [13500, 365], [15000, 390], [16000, 398], [17000, 396], [18000, 376],
      [18500, 362], [19000, 340], [20000, 300],
    ] as [number, number][],
    /** Freno motor: par de pérdidas = a + b·rpm (N·m, negativo). */
    frictionA: 10,
    frictionB: 0.0045,
    inertia: 0.03,
  },

  // ── Transmisión ───────────────────────────────────────────────────────────
  drivetrain: {
    /** Relación total motor/rueda por marcha (incluye grupo). */
    /** 1.ª corta ~115 km/h; 8.ª da los 340 km/h a ~18.000 rpm (pico de potencia). */
    gears: [22.19, 18.89, 16.09, 13.7, 11.66, 9.93, 8.46, 7.2],
    reverse: 24,
    efficiency: 0.92,
    /** Tiempo de cambio con corte de encendido (s). */
    shiftTime: 0.03,
    clutch: {
      maxTorque: 1400,
      /** Embrague automático de salida: muerde entre estas rpm. */
      biteStartRpm: 9500,
      biteFullRpm: 10500,
    },
    /** Autoblocante de discos: precarga + rampa·|par de entrada|. */
    diff: { preload: 100, powerRamp: 0.4, coastRamp: 0.25 },
    autoShift: { upRpm: 18600, downRpm: 12500, downRpmBraking: 15000 },
  },

  // ── Frenos ────────────────────────────────────────────────────────────────
  brakes: {
    /** Par total máximo (las cuatro ruedas) con el pedal a fondo. */
    maxTorque: 13_000,
    /** Fracción del par al eje delantero. */
    frontBias: 0.57,
    /** Constante de tiempo del circuito hidráulico (s). */
    responseTime: 0.035,
  },

  // ── Dirección ─────────────────────────────────────────────────────────────
  steering: {
    /** Ángulo máximo de las ruedas (rad) a velocidad cero ≈ 20°. */
    maxAngle: 0.35,
    ackermann: 0.5,
    /** Ángulo del volante a tope (rad) para la animación. */
    wheelLock: 1.75,
  },

  // ── Ayudas ────────────────────────────────────────────────────────────────
  aids: {
    abs: { targetSlip: 0.105, gain: 7 },
    tc: { targetSlip: 0.1, gain: 3 },
    esc: { slipAngleLimit: 0.09, yawMargin: 0.08, countersteer: 0.9, brakeGain: 2500 },
  },

  // ── Teclado (dirección progresiva y rampas) ──────────────────────────────
  keyboard: {
    /**
     * Ángulo máximo según la velocidad: [km/h, fracción del máximo].
     * Calibrado con la física: con la tecla a fondo la rueda llega justo al
     * agarre máximo (L·a_máx(v)/v² + 0,02 rad), sin pasarse.
     */
    steerLimit: [[0, 1], [40, 1], [60, 0.7], [90, 0.38], [120, 0.27], [160, 0.2], [200, 0.17], [250, 0.15], [300, 0.137], [360, 0.13]] as [number, number][],
    /** Velocidad de giro (fracción del límite por segundo) según la velocidad. */
    steerRate: [[0, 3.2], [150, 2.4], [300, 1.8]] as [number, number][],
    /** Retorno al centro (fracción por segundo). */
    returnRate: 4.5,
    throttleRise: 4.0,
    throttleFall: 8.0,
    brakeRise: 6.0,
    brakeFall: 9.0,
  },

  // ── Modo principiante (el coche es el mismo; cambian las ayudas y lo que castiga salirse) ──
  beginner: {
    /** Hierba y grava más benévolas: siguen frenando, pero no atrapan. */
    surfaces: { grass: { grip: 0.8, rolling: 0.03, bump: 0.006 }, gravel: { grip: 0.65, rolling: 0.12, bump: 0.01 } },
    /** Control de tracción y estabilidad que actúan antes. */
    tc: { targetSlip: 0.075, gain: 3.5 },
    esc: { slipAngleLimit: 0.07, yawMargin: 0.06, countersteer: 1, brakeGain: 2800 },
    /** Dirección más suave: fracción del límite y de la velocidad de giro del teclado. */
    steerLimit: 0.95,
    steerRate: 0.7,
    /** Frenada automática: agarre que da por seguro (el del experto ronda 0,92). */
    coachGrip: 0.62,
    /** Apoyo de dirección cuando el coche va a salirse (0 = nada). */
    laneHelp: 0.6,
    /** Segundos atascado, o del revés, antes de volver solo a la pista. */
    rescueAfter: 2.5,
  },
};

export type CarConfig = typeof carConfig;

const { surfaces, tc, esc, steerLimit, steerRate } = carConfig.beginner;
/** El mismo coche con los ajustes del modo principiante. */
export const beginnerConfig: CarConfig = {
  ...carConfig,
  surfaces: { ...carConfig.surfaces, ...surfaces },
  aids: { ...carConfig.aids, tc, esc },
  keyboard: {
    ...carConfig.keyboard,
    steerLimit: carConfig.keyboard.steerLimit.map(([v, k]) => [v, v <= 60 ? k : k * steerLimit]),
    steerRate: carConfig.keyboard.steerRate.map(([v, k]) => [v, k * steerRate]),
  },
};
