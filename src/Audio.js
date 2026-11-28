// FILE: src/Audio.js
// СПРИНТ 4: Процедурный аудио-движок «Зазеркалья». НИ ОДНОГО аудиофайла:
// весь звук синтезируется Web Audio API из осцилляторов и белого шума.
//
// RPG-РАСШИРЕНИЕ: ДИНАМИЧЕСКИЙ САУНДТРЕК. Музыкальные темы переключаются по
// биому/бою/боссу из простых нотных последовательностей (Сид по-прежнему
// шагает на дроне). Дополнительно: гроза (басовый рокот) и дождь (липкий шум).
//
// Архитектура графа:
//   [дрон-осцилляторы] -> [lowpass] -> ambientGain ┐
//   [музыкальный секвенсор] -> [lowpass] -> musicGain ├-> masterGain -> destination
//   [дождь: шум-loop]    -> rainGain ──────────────┘
//   [SFX: шум/осц]     -> sfxGain ─────────────────┘

// Помощник: нота -> частота (semitone offset от базы).
function note(base, semitone) {
  return base * Math.pow(2, semitone / 12);
}

// ТЕМЫ: { name, base, sequence, interval (с), wave, gain, percussion (0|1|2),
// harmony (смещение 2-го голоса на каждой второй ноте), bass (гулкий басовый
// пульс каждый 4-й шаг), sparkle (колокольчик затей на каждой 4-й ноте) }.
// percussion: 0 — нет, 1 — редкий тик, 2 — боевой ритм.
// НАКАТ «БОГАТЫЙ САУНДТРЕК» (п.8): темы разрослись в многослойные партии,
// добавлены отдельные сцены: 'menu' (самая живая — арпеджио-шторм главного
// меню) и 'pause' (тихое дыхание остановленного времени).
const MUSIC_THEMES = {
  menu: {
    base: 262, interval: 0.34, wave: 'triangle', gain: 0.06, percussion: 1, harmony: 7, bass: true, sparkle: true,
    sequence: [0, 4, 7, 12, 16, 12, 7, 4, 0, 4, 9, 12, 14, 12, 9, 4, 0, 7, 12, 16, 19, 16, 12, 7, 4, 7, 10, 14, 12, 7, 4, 2],
  },
  pause: { base: 196, sequence: [0, 3, -2, 5, 3, -5, 0, -2], interval: 2.6, wave: 'sine', gain: 0.045, percussion: 0, harmony: 3 },
  waste: { base: 220, sequence: [0, 3, 7, 10, 7, 3, 12, 10], interval: 1.5, wave: 'triangle', gain: 0.05, percussion: 0, harmony: 12, sparkle: true },
  forest: { base: 174, sequence: [0, 1, 5, 7, 5, 8, 7, 5, 1, 0, -2, 1], interval: 1.8, wave: 'sine', gain: 0.05, percussion: 1, harmony: 3, bass: true },
  clock: { base: 246, sequence: [0, 4, 7, 12, 11, 7, 4, 7, 0, 4, 7, 14], interval: 0.9, wave: 'square', gain: 0.028, percussion: 1, harmony: 7, sparkle: true },
  crystal: { base: 293, sequence: [0, 7, 12, 16, 19, 16, 12, 7], interval: 2.0, wave: 'sine', gain: 0.045, percussion: 0, harmony: 12, sparkle: true },
  swamp: { base: 138, sequence: [0, 1, 0, 5, 6, 5, 1, 0, 6, 5, 1, -2], interval: 2.1, wave: 'sine', gain: 0.055, percussion: 0, harmony: 7, bass: true },
  ash: { base: 110, sequence: [0, -2, 3, 0, 5, 3, -4, -2], interval: 2.2, wave: 'sawtooth', gain: 0.03, percussion: 1, harmony: 12, bass: true },
  combat: { base: 164, sequence: [0, 3, 5, 7, 10, 7, 5, 3], interval: 0.5, wave: 'sawtooth', gain: 0.04, percussion: 2, harmony: 7, bass: true },
  dungeon: { base: 130, sequence: [0, 6, 3, 6, 8, 6, 1, 6], interval: 1.7, wave: 'triangle', gain: 0.05, percussion: 1, harmony: 5 },
  boss: { base: 155, sequence: [0, 1, 6, 5, 8, 5, 6, 1, 0, 1, 6, 7], interval: 0.42, wave: 'sawtooth', gain: 0.045, percussion: 2, harmony: 7, bass: true },
  madness: { base: 233, sequence: [0, 6, 1, 7, 3, 8, 1, 6], interval: 0.85, wave: 'sine', gain: 0.05, percussion: 0, harmony: 1 },
  ending: { base: 261, sequence: [0, 4, 7, 11, 12, 16, 11, 7, 4, 0], interval: 1.1, wave: 'triangle', gain: 0.05, percussion: 0, harmony: 7 },
};

// СПРИНТ «ЗВУК» п.7: СТИНГЕРЫ — короткие фразы-молнию на события. Формат:
// [полутон, волна, уровень, задержка, длительность?]. Играются в музыкальную
// шину (общее «воздушное» пространство), звучат ОДИН за раз — игровые фанфары,
// а не музыка, поэтому перебивающей защитой служит _stingerAt.
const STINGERS = {
  victory:   { base: 262, dur: 0.55, notes: [[0, 'triangle', 0.07, 0], [4, 'triangle', 0.07, 0.12], [7, 'triangle', 0.07, 0.24], [12, 'sine', 0.055, 0.36, 0.9]] },
  death:     { base: 196, dur: 0.7,  notes: [[7, 'sawtooth', 0.05, 0], [3, 'sawtooth', 0.05, 0.32], [0, 'sawtooth', 0.05, 0.66], [-5, 'sawtooth', 0.045, 1.05, 1.3]] },
  quest:     { base: 330, dur: 0.45, notes: [[0, 'sine', 0.075, 0], [7, 'sine', 0.075, 0.11], [12, 'sine', 0.065, 0.22, 0.6], [24, 'sine', 0.028, 0.34, 0.6]] },
  discovery: { base: 392, dur: 0.4,  notes: [[12, 'sine', 0.05, 0], [7, 'sine', 0.045, 0.1], [19, 'sine', 0.04, 0.2, 0.55]] },
  skill:     { base: 293, dur: 0.45, notes: [[0, 'sine', 0.05, 0], [5, 'sine', 0.05, 0.09], [9, 'sine', 0.05, 0.18], [14, 'sine', 0.045, 0.29, 0.65]] },
  bossphase: { base: 165, dur: 0.5,  notes: [[0, 'sawtooth', 0.075, 0], [1, 'sawtooth', 0.065, 0.18], [-2, 'sawtooth', 0.065, 0.38, 0.8]], noise: { level: 0.06, f: 300, decay: 0.22 } },
  mimic:     { base: 220, dur: 0.3,  notes: [[8, 'sine', 0.06, 0], [7, 'sine', 0.06, 0.15], [6, 'sine', 0.06, 0.3, 0.5]] },
  secret:    { base: 247, dur: 0.5,  notes: [[0, 'sine', 0.05, 0], [6, 'sine', 0.05, 0.14], [13, 'sine', 0.045, 0.3, 0.7]] },
};

// СПРИНТ «ЗВУК» п.6: БИОМНЫЕ ЭМБИЕНТ-СЛОИ. Каждый край получает «дыхание»:
// непрерывный шумовой пласт через фильтр с медленным LFO-блужданием среза,
// плюс разрядчик редких событий (_scheduleBioEvent): капли пещер, бульки
// болота, треск углей, звон кристаллов, тиканье механизмов, скрип спор.
// noise: {type, f, Q, rate, lfoF, lfoD, gain} — gain под ветреный множитель.
const BIO_AMBIENT = {
  waste:   { noise: { type: 'bandpass', f: 185, Q: 0.8, rate: 0.5, lfoF: 0.07, lfoD: 120, gain: 0.15, windable: true }, event: 'creak' },
  forest:  { noise: { type: 'highpass', f: 2400, Q: 0.4, rate: 1.35, lfoF: 0.05, lfoD: 0, gain: 0.04 }, event: 'rustle' },
  clock:   { noise: { type: 'bandpass', f: 95, Q: 2.0, rate: 0.4, lfoF: 0.03, lfoD: 28, gain: 0.13 }, event: 'tick' },
  crystal: { noise: { type: 'bandpass', f: 3200, Q: 6, rate: 1.0, lfoF: 0.11, lfoD: 1500, gain: 0.03 }, event: 'glass' },
  swamp:   { noise: { type: 'lowpass', f: 220, Q: 0.6, rate: 0.35, lfoF: 0.04, lfoD: 70, gain: 0.14 }, event: 'bubble' },
  ash:     { noise: { type: 'lowpass', f: 90, Q: 0.8, rate: 0.3, lfoF: 0.025, lfoD: 38, gain: 0.16, windable: true }, event: 'crackle' },
  dungeon: { noise: { type: 'lowpass', f: 145, Q: 0.9, rate: 0.4, lfoF: 0.05, lfoD: 55, gain: 0.15 }, event: 'drip' },
};

export class AudioManager {
  constructor() {
    this.context = null;
    this.masterGain = null;
    this.ambientGain = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.rainGain = null;

    this.ambientRunning = false;
    this.paused = false;
    this._ambientLevel = 0.16;
    this._pausedLevel = 0.035;

    this._noiseBuffer = null;
    this._distortionCurve = null;
    this._bellTimer = null;
    this._droneNodes = [];

    // RPG: музыкальный секвенсор.
    this._musicMode = null;
    this._musicStep = 0;
    this._musicTimer = null;
    this._musicLevel = 0.3;      // рабочая громкость темы
    this._rainSource = null;     // зацикленный шум дождя
    this._rainLevel = 0;

    // ПОЗИЦИОННЫЙ ЗВУК (п.4): слушатель (игрок) и боевой «накал» музыки (п.13).
    this._listener = { x: 0, z: 0, yaw: 0 };
    this._intensity = 0.4;
    this._intensityTarget = 0.4;

    // СПРИНТ «ЗВУК»: реверб-зал, биомные эмбиент-слои и их разрядчик мелких
    // событий (капли/бульки/треск/шелест — что-то одно, что звучит сейчас).
    this._reverbSend = null;
    this._reverbSendGain = null;
    this._convolver = null;
    this._reverbSpace = 'short';
    this._bioLayers = {};      // лениво построенные layer-объекты по ключу биома
    this._bioId = null;        // звучащий сейчас эмбиент ('waste'|'dungeon'|…)
    this._bioWind = 1;
    this._bioTimer = null;
    this._stingerAt = 0;       // защита от наложения двух стингеров в мгновение
  }

  /**
   * Первый пользовательский жест: создаёт контекст, будит его и запускает
   * эмбиент. Идемпотентен — зовите хоть каждый клик, лишнего не сделает.
   */
  unlock() {
    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;

      this.context = new AudioContextClass();
      this.masterGain = this.context.createGain();
      this.masterGain.gain.value = 0.9;
      this.masterGain.connect(this.context.destination);

      this.sfxGain = this.context.createGain();
      this.sfxGain.gain.value = 0.8;
      this.sfxGain.connect(this.masterGain);

      this.ambientGain = this.context.createGain();
      this.ambientGain.gain.value = 0;
      this.ambientGain.connect(this.masterGain);

      // RPG: канал динамической музыки с общим «воздушным» срезом.
      this.musicGain = this.context.createGain();
      this.musicGain.gain.value = 0;
      this.musicGain.connect(this.masterGain);
      const musicFilter = this.context.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 950;
      musicFilter.Q.value = 0.4;
      this._musicBus = musicFilter;
      musicFilter.connect(this.musicGain);

      // RPG: канал дождя (зацикленный шум начинается лениво).
      this.rainGain = this.context.createGain();
      this.rainGain.gain.value = 0;
      this.rainGain.connect(this.masterGain);
      const rainFilter = this.context.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1400;
      rainFilter.Q.value = 0.35;
      rainFilter.connect(this.rainGain);
      this._rainFilter = rainFilter;

      // -----------------------------------------------------------
      // СПРИНТ «ЗВУК» п.6: КОНВОЛЮЦИОННЫЙ ЗАЛ. Импульс рождается процедурно
      // (шум с экспоненциальным спадом, два независимых стерео-канала) —
      // настоящий reverb без единого аудиофайла. Структура:
      //   sfxGain/musicBus ──(малые посылы)──> _reverbSend -> Convolver -> master
      // Уровень посыла и длину зала задаёт главный цикл (setReverbEnv):
      // в поле короткое эхо, в подземельях — пещерный хвост 2.6 с.
      // -----------------------------------------------------------
      // Топология: _sfxWet/_musicWet → _reverbSend (хаб) → _reverbSendGain
      // (уровень «мокрости» от setReverbEnv) → Convolver → master. Сухой путь
      // не тронут: копия сигнала в мастер НЕ заводится.
      this._convolver = this.context.createConvolver();
      this._convolver.buffer = this._makeImpulse(1.1);
      this._reverbSend = this.context.createGain();
      this._reverbSendGain = this.context.createGain();
      this._reverbSendGain.gain.value = 0.0001;
      this._reverbSend.connect(this._reverbSendGain);
      this._reverbSendGain.connect(this._convolver);
      this._convolver.connect(this.masterGain);
      this._sfxWet = this.context.createGain();
      this._sfxWet.gain.value = 0.14;
      this.sfxGain.connect(this._sfxWet);
      this._sfxWet.connect(this._reverbSend);
      this._musicWet = this.context.createGain();
      this._musicWet.gain.value = 0.1;
      musicFilter.connect(this._musicWet);
      this._musicWet.connect(this._reverbSend);
      this._reverbSpace = 'short';

      // СПРИНТ «ЗВУК» п.6: шина БИОМНОГО эмбиента (ветер/кроны/механизмы/бульки).
      // На masterGain напрямую (ambientGain — это личный гейн ДРОНА 0.16, он
      // задавил бы слои до неслышимости); пауза глушит её явно в setPaused.
      this.bioGain = this.context.createGain();
      this.bioGain.gain.value = 1;
      this.bioGain.connect(this.masterGain);

      const sampleRate = this.context.sampleRate;
      this._noiseBuffer = this.context.createBuffer(1, sampleRate, sampleRate);
      const noiseData = this._noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseData.length; i += 1) noiseData[i] = Math.random() * 2 - 1;

      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i += 1) {
        const x = (i / 255) * 2 - 1;
        curve[i] = Math.tanh(x * 3.2);
      }
      this._distortionCurve = curve;
    }

    if (this.context.state === 'suspended') this.context.resume();
    this.startAmbient();
  }

  // ---------------------------------------------------------------------------
  // ШАГ 1.1: ЭМБИЕНТ — давящий низкочастотный дрон + колокольчики безумия
  // ---------------------------------------------------------------------------

  startAmbient() {
    if (!this.context || this.ambientRunning) return;
    this.ambientRunning = true;
    const now = this.context.currentTime;

    this.ambientGain.gain.setValueAtTime(0, now);
    this.ambientGain.gain.linearRampToValueAtTime(this._ambientLevel, now + 4);

    const droneFilter = this.context.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 240;
    droneFilter.Q.value = 0.7;
    droneFilter.connect(this.ambientGain);

    const droneVoices = [
      { type: 'sine', frequency: 55.0, level: 0.5 },
      { type: 'sine', frequency: 55.8, level: 0.42 },
      { type: 'triangle', frequency: 82.4, level: 0.2 },
      { type: 'sine', frequency: 36.7, level: 0.34 },
    ];
    for (const voice of droneVoices) {
      const oscillator = this.context.createOscillator();
      oscillator.type = voice.type;
      oscillator.frequency.value = voice.frequency;
      const voiceGain = this.context.createGain();
      voiceGain.gain.value = voice.level;
      oscillator.connect(voiceGain);
      voiceGain.connect(droneFilter);
      oscillator.start(now);
      this._droneNodes.push(oscillator, voiceGain);
    }

    const breathLfo = this.context.createOscillator();
    breathLfo.frequency.value = 0.06;
    const breathDepth = this.context.createGain();
    breathDepth.gain.value = 70;
    breathLfo.connect(breathDepth);
    breathDepth.connect(droneFilter.frequency);
    breathLfo.start(now);
    this._droneNodes.push(breathLfo, breathDepth, droneFilter);

    this._scheduleBell();
    // RPG: музыка стартует вместе с эмбиентом (тема задаётся снаружи).
    this._scheduleMusicStep(300);
    // СПРИНТ «ЗВУК»: разрядчик биомной мелочи (капли/тики/бульки) тикает всегда.
    this._scheduleBioEvent();
  }

  /** Редкие диссонирующие колокольчики: каждые 5-14 секунд, никогда в такт. */
  _scheduleBell() {
    this._bellTimer = setTimeout(() => {
      this._playBell();
      this._scheduleBell();
    }, 5000 + Math.random() * 9000);
  }

  _playBell() {
    if (!this._sfxReady() || this.paused) return;
    const now = this.context.currentTime;
    const baseFrequencies = [392, 415.3, 466.16, 311.13];
    const base = baseFrequencies[(Math.random() * baseFrequencies.length) | 0] * (Math.random() < 0.4 ? 0.5 : 1);
    const duration = 3 + Math.random() * 2.5;

    for (const [frequency, level] of [[base, 0.05], [base * 1.4142, 0.028]]) {
      const oscillator = this.context.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency * (0.996 + Math.random() * 0.008);
      const envelope = this.context.createGain();
      envelope.gain.setValueAtTime(0, now);
      envelope.gain.linearRampToValueAtTime(level, now + 0.03);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(envelope);
      envelope.connect(this.masterGain);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.1);
    }
  }

  // ---------------------------------------------------------------------------
  // RPG: ДИНАМИЧЕСКИЙ САУНДТРЕК — nотный секвенсор поверх дрона
  // ---------------------------------------------------------------------------

  /**
   * Переключение музыкальной темы. Режимы см. MUSIC_THEMES. Идемпотентно:
   * повторный вызов с тем же режимом — no-op. Музыка мягко вплывает.
   */
  setMusicMode(mode) {
    if (mode === this._musicMode) return;
    this._musicMode = mode;
    this._musicStep = 0;
    if (!this.context || !this.musicGain) return;
    // Мягкая смена темы: короткое приглушение и возврат.
    const now = this.context.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(Math.max(this.musicGain.gain.value, 0.0001), now);
    this.musicGain.gain.exponentialRampToValueAtTime(0.02, now + 0.35);
    // П.8: музыка больше НЕ глохнет на паузе — там живёт своя тема 'pause'.
    this.musicGain.gain.exponentialRampToValueAtTime(this._musicLevel, now + 1.6);
  }

  /** Тик секвенсора: играет ноту текущей темы и планирует следующую. */
  _scheduleMusicStep(delayMs = 0) {
    if (this._musicTimer) clearTimeout(this._musicTimer);
    this._musicTimer = setTimeout(() => {
      this._playMusicNote();
      const theme = MUSIC_THEMES[this._musicMode];
      const intervalMs = theme ? theme.interval * 1000 : 1500;
      this._scheduleMusicStep(intervalMs * (0.92 + Math.random() * 0.16));
    }, delayMs);
  }

  _playMusicNote() {
    if (!this._sfxReady()) return;
    const theme = MUSIC_THEMES[this._musicMode];
    if (!theme) return;
    // П.13: накал плавно ползёт к цели (раз в ноту — без рывков).
    this._intensity += (this._intensityTarget - this._intensity) * 0.12;
    const combatMode = this._musicMode === 'combat' || this._musicMode === 'boss';
    const heat = combatMode ? this._intensity : 0.4;
    const now = this.context.currentTime;
    const step = this._musicStep;
    const semitone = theme.sequence[step % theme.sequence.length];
    this._musicStep += 1;
    // Безумие расстраивает каждую ноту вверх-вниз.
    const detune = this._musicMode === 'madness' ? 1 + (Math.random() - 0.5) * 0.06 : 1;
    const frequency = note(theme.base, semitone) * detune;
    const duration = Math.max(theme.interval * 1.7, 0.6);

    // Основной голос + тихая октава ниже — у настоящего лэмба подложка всегда такая.
    for (const [freqMul, level] of [[1, theme.gain], [0.5, theme.gain * 0.55]]) {
      const oscillator = this.context.createOscillator();
      oscillator.type = theme.wave;
      oscillator.frequency.value = frequency * freqMul;
      const envelope = this.context.createGain();
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.exponentialRampToValueAtTime(level, now + 0.06);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(envelope);
      envelope.connect(this._musicBus);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.05);
    }

    // НАКАТ «БОГАТЫЙ САУНДТРЕК»: второй голос-гармония (квинта/терция/октава)
    // на каждой второй ноте — партия дышит, а не бормочет в один голос.
    if (theme.harmony != null && step % 2 === 0) {
      this._musicTone(note(theme.base, semitone + theme.harmony) * detune, theme.wave,
        theme.gain * (combatMode ? 0.24 + heat * 0.25 : 0.34), Math.max(0.4, theme.interval * 0.9), 0.03);
    }
    // Басовый пульс: каждый 4-й шаг — низкий подступ, на котором лежит такт.
    // П.13: в бою бас включается только при накале ≥ 0.34 (малые стычки без него).
    if (theme.bass && step % 4 === 1 && (!combatMode || heat >= 0.34)) {
      this._musicTone(note(theme.base * 0.5, theme.sequence[0]), 'sine', theme.gain * (combatMode ? 0.4 + heat * 0.35 : 0.6), theme.interval * 2.2, 0.02);
    }
    // Колокольная искра: каждая 4-я нота получает высокий «блеск» — темы
    // с sparkle читаются как россыпь зеркал (меню/кристаллы/часы/пустоши).
    // П.13: в бою искра — привилегия пика схватки (накал ≥ 0.67).
    if (theme.sparkle && step % 4 === 3 && (!combatMode || heat >= 0.67)) {
      this._musicTone(note(theme.base * 2, semitone + 12), 'sine', theme.gain * 0.3, 0.5, 0.008);
    }

    // Перкуссия темы: тик — для часов/данжей, боевой ритм — для combat/boss.
    if (theme.percussion === 1 && this._musicStep % 2 === 0) {
      this._musicPercHit(0.045, 2400, 0.03);
    } else if (theme.percussion === 2) {
      const strong = this._musicStep % 2 === 1;
      this._musicPercHit(strong ? 0.09 : 0.05, strong ? 900 : 1900, strong ? 0.07 : 0.045);
    }
  }

  /** Одна нота в музыкальную шину (гармония/бас/блёстки секвенсора). */
  _musicTone(frequency, wave, level, duration, attack) {
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    oscillator.type = wave;
    oscillator.frequency.value = frequency;
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(level, 0.0002), now + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration + attack);
    oscillator.connect(envelope);
    envelope.connect(this._musicBus);
    oscillator.start(now);
    oscillator.stop(now + duration + attack + 0.05);
  }

  /** Короткий шумовой удар в музыкальную шину. */
  _musicPercHit(level, lowpassFreq, decay) {
    const now = this.context.currentTime;
    const source = this._noiseSource(1.1);
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpassFreq;
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(level, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this._musicBus);
    source.start(now, Math.random() * 0.5);
    source.stop(now + decay + 0.02);
  }

  /**
   * Уровень дождя 0..1: зацикленный шум через bandpass. Уровень задаёт погода.
   */
  setRainLevel(level) {
    this._rainLevel = level;
    if (!this.context || !this.rainGain) return;
    if (level > 0 && !this._rainSource) {
      this._rainSource = this._noiseSource(1);
      this._rainSource.loop = true;
      this._rainSource.connect(this._rainFilter);
      this._rainSource.start();
    }
    const now = this.context.currentTime;
    const gain = this.rainGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(Math.max(gain.value, 0.0001), now);
    gain.linearRampToValueAtTime(level * 0.16, now + 0.8);
  }

  /** Грозовой рокот: низкий шумовой удар + суб-бас, который «обваливается». */
  playThunder() {
    if (!this._sfxReady() || this.paused) return;
    const now = this.context.currentTime;

    const rumble = this._noiseSource(0.32);
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(90, now + 1.4);
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(0.34, now + 0.05);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);
    rumble.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.sfxGain);
    rumble.start(now);
    rumble.stop(now + 2);

    const sub = this.context.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(58, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 1.2);
    const subGain = this.context.createGain();
    subGain.gain.setValueAtTime(0.22, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 1.5);
  }

  /** Кристаллический перезвон (сбор ресурсов, магические открытия).
   *  П.4: опциональный `at {x,z}` — источник звучит из точки мира. */
  playChime(pitch = 1, at = null) {
    if (!this._sfxReady()) return;
    const bus = at ? this._spatialIn(at) : null;
    if (bus === false) return;
    const out = bus || this.sfxGain;
    const now = this.context.currentTime;
    const base = 1180 * pitch;
    for (const [frequency, level, delay] of [[base, 0.07, 0], [base * 1.5, 0.05, 0.07]]) {
      const oscillator = this.context.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      const envelope = this.context.createGain();
      envelope.gain.setValueAtTime(0.0001, now + delay);
      envelope.gain.exponentialRampToValueAtTime(level, now + delay + 0.015);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.9);
      oscillator.connect(envelope);
      envelope.connect(out);
      oscillator.start(now + delay);
      oscillator.stop(now + delay + 1);
    }
  }

  // ---------------------------------------------------------------------------
  // ШАГ 4.3: ПАУЗА — дрон/музыка приглушаются, но не умирают
  // ---------------------------------------------------------------------------

  setPaused(paused) {
    if (paused === this.paused) return;
    this.paused = paused;

    // П.8: ОТДЕЛЬНАЯ ТЕМА ПАУЗЫ. Запоминаем, что играло до паузы, форсом
    // включаем 'pause' (тихое дыхание остановленного времени), а при выходе
    // возвращаем прежний режим. setMusicMode идемпотентен, поэтому сначала
    // сбрасываем _musicMode, чтобы переключение реально произошло.
    if (paused) {
      this._prePauseMode = this._musicMode;
      if (this._musicMode !== 'pause') {
        this._musicMode = null;
        this.setMusicMode('pause');
      }
    } else {
      const resume = this._prePauseMode && this._prePauseMode !== 'pause' ? this._prePauseMode : 'waste';
      this._prePauseMode = null;
      this._musicMode = null;
      this.setMusicMode(resume);
    }

    if (!this.context || !this.ambientRunning) return;
    const now = this.context.currentTime;

    const ambient = this.ambientGain.gain;
    ambient.cancelScheduledValues(now);
    ambient.setValueAtTime(ambient.value, now);
    ambient.linearRampToValueAtTime(paused ? this._pausedLevel : this._ambientLevel, now + 0.35);
    // СПРИНТ «ЗВУК»: биомный эмбиент на паузе глохнет до шёпота — мир
    // «остановлен» вместе со временем, но не в вакуум.
    if (this.bioGain) {
      const bio = this.bioGain.gain;
      bio.cancelScheduledValues(now);
      bio.setValueAtTime(bio.value, now);
      bio.linearRampToValueAtTime(paused ? 0.22 : 1, now + 0.4);
    }
    // Музыку НЕ мутим: тема паузы должна звучать сама по себе.
  }

  // ---------------------------------------------------------------------------
  // ШАГ 1.2: SFX — короткие процедурные звуки
  // ---------------------------------------------------------------------------

  /** П.4: позиция и курс слушателя (зовётся из игрового цикла каждый кадр). */
  setListener(x, z, yaw) {
    this._listener.x = x;
    this._listener.z = z;
    this._listener.yaw = yaw;
  }

  /** П.13: целевой накал боевой музыки 0..1 (вычисляется в main). */
  setIntensity(value) {
    this._intensityTarget = Math.max(0, Math.min(1, value));
  }

  // ---------------------------------------------------------------------------
  // СПРИНТ «ЗВУК» п.6: КОНВОЛЮЦИОННЫЙ ЗАЛ + БИОМНЫЙ ЭМБИЕНТ
  // ---------------------------------------------------------------------------

  /** Процедурный импульс реверба: стерео, шум с экспоненциальным спадом,
   *  верх хвоста «темнеет» (грубый lowpass во времени) — как в настоящем зале. */
  _makeImpulse(seconds) {
    const rate = this.context.sampleRate;
    const len = Math.max(32, Math.floor(rate * seconds));
    const buffer = this.context.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        const t = i / len;
        const decay = Math.exp(-3.2 * t) * (1 - t);
        const white = Math.random() * 2 - 1;
        last = last * 0.35 + white * 0.65;
        data[i] = last * decay * 0.6;
      }
    }
    return buffer;
  }

  /**
   * Пространство от главного цикла: amount — мокрость зала (0..~0.4),
   * space — 'short' (улица) | 'long' (пещеры/подземелья). Мокрость мягко
   * догоняется, импульс меняется только при смене space (без щелчков:
   * переключение редкое и при низком уровне посыла).
   */
  setReverbEnv(amount, space = 'short') {
    if (!this.context || !this._reverbSendGain) return;
    const now = this.context.currentTime;
    const g = this._reverbSendGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(Math.max(0.001, amount), now + 1.6);
    if (space !== this._reverbSpace) {
      this._reverbSpace = space;
      this._convolver.buffer = this._makeImpulse(space === 'long' ? 2.6 : 1.1);
    }
  }

  /**
   * Эмбиент провинции: id — номер биома (0..5) или 'dungeon'. Кросс-фейд
   * ~2.6 с: границы не «хлопают» новыми звуками — как визуальный дебаунс
   * WeatherFX, только для ушей. wind — штормовой множитель ветреных краёв.
   */
  setBiomeAmbient(id, { wind = 1 } = {}) {
    const key = typeof id === 'string' ? id : ({ 0: 'waste', 1: 'forest', 2: 'clock', 3: 'crystal', 4: 'swamp', 5: 'ash' })[id];
    if (!key) return;
    this._bioWind = wind;
    if (key !== this._bioId) this._bioId = key;
    if (!this.context || !this.ambientRunning) return;
    this._ensureBioLayer(key);
    this._applyBioGains(key);
  }

  /** Ленивая постройка слоя: зацикленный шум → фильтр (LFO блуждает срезом) → gain. */
  _ensureBioLayer(key) {
    if (this._bioLayers[key] || !this.context || !this.bioGain) return;
    const n = BIO_AMBIENT[key].noise;
    const source = this._noiseSource(n.rate);
    source.loop = true;
    const filter = this.context.createBiquadFilter();
    filter.type = n.type;
    filter.frequency.value = n.f;
    filter.Q.value = n.Q;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.bioGain);
    let lfo = null; let lfoDepth = null;
    if (n.lfoD > 0) {
      lfo = this.context.createOscillator();
      lfo.frequency.value = n.lfoF;
      lfoDepth = this.context.createGain();
      lfoDepth.gain.value = n.lfoD;
      lfo.connect(lfoDepth);
      lfoDepth.connect(filter.frequency);
      lfo.start();
    }
    source.start(0, Math.random());
    this._bioLayers[key] = { source, filter, gain, lfo, lfoDepth };
  }

  /** Целевой gain слоя с кросс-фейдом; ветреные края слышат шторм сильнее. */
  _applyBioGains(key) {
    const layer = this._bioLayers[key];
    if (!layer || !this.context) return;
    const cfg = BIO_AMBIENT[key];
    const active = key === this._bioId;
    const windMul = active && cfg.noise.windable ? this._bioWind : 1;
    const target = active ? cfg.noise.gain * windMul : 0;
    const now = this.context.currentTime;
    layer.gain.gain.cancelScheduledValues(now);
    layer.gain.gain.setValueAtTime(layer.gain.gain.value, now);
    layer.gain.gain.linearRampToValueAtTime(target, now + 2.6);
  }

  /** Разрядчик мелочи текущего края: редкие капли/бульки/треск/тики. */
  _scheduleBioEvent() {
    if (this._bioTimer) clearTimeout(this._bioTimer);
    this._bioTimer = setTimeout(() => {
      this._playBioEvent();
      this._scheduleBioEvent();
    }, 700 + Math.random() * 2600);
  }

  _playBioEvent() {
    if (!this._sfxReady() || this.paused || !this._bioId) return;
    const cfg = BIO_AMBIENT[this._bioId];
    if (!cfg) return;
    const base = this.context.currentTime;
    const pan = this.context.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 1.2;
    pan.connect(this.bioGain);

    const blip = (fa, fb, level, dur, wave = 'sine', biquad = null, at = 0) => {
      const t = base + at;
      const osc = this.context.createOscillator();
      osc.type = wave;
      osc.frequency.setValueAtTime(fa, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fb), t + dur);
      const env = this.context.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(level, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(env);
      if (biquad) {
        const f = this.context.createBiquadFilter();
        f.type = biquad[0]; f.frequency.value = biquad[1]; f.Q.value = biquad[2] ?? 1;
        env.connect(f);
        f.connect(pan);
      } else {
        env.connect(pan);
      }
      osc.start(t);
      osc.stop(t + dur + 0.05);
    };
    const hiss = (level, dur, type, f, Q = 1, at = 0) => {
      const t = base + at;
      const src = this._noiseSource(1);
      const flt = this.context.createBiquadFilter();
      flt.type = type; flt.frequency.value = f; flt.Q.value = Q;
      const env = this.context.createGain();
      env.gain.setValueAtTime(level, t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(flt); flt.connect(env); env.connect(pan);
      src.start(t, Math.random() * 0.5);
      src.stop(t + dur + 0.05);
    };

    switch (cfg.event) {
      case 'creak': // споровый скрип великанов-грибов
        blip(70 + Math.random() * 40, 46, 0.026, 0.5, 'sawtooth', ['lowpass', 220, 0.8]);
        break;
      case 'rustle': // шелест кровавых крон
        hiss(0.013, 0.14, 'highpass', 3000);
        if (Math.random() < 0.5) hiss(0.009, 0.1, 'highpass', 3600, 1, 0.16);
        break;
      case 'tick': // механизм Кладбища Часов всё ещё идёт
        blip(1650, 1500, 0.018, 0.025, 'square');
        if (Math.random() < 0.6) blip(1900, 1700, 0.013, 0.02, 'square', null, 0.09);
        break;
      case 'glass': { // звон кристальных игл на ветру
        const f = 2200 + Math.random() * 1600;
        blip(f, f * 0.98, 0.011, 0.4);
        blip(f * 1.5, f * 1.49, 0.006, 0.35, 'sine', null, 0.02);
        break;
      }
      case 'bubble': // болото переваривает что-то
        blip(130 + Math.random() * 110, 420, 0.028, 0.07);
        if (Math.random() < 0.4) blip(110, 320, 0.02, 0.06, 'sine', null, 0.1);
        break;
      case 'crackle': { // тлеющие угли Фронтира
        const bursts = 1 + ((Math.random() * 3) | 0);
        for (let i = 0; i < bursts; i += 1) {
          hiss(0.016, 0.025, 'bandpass', 2100 + Math.random() * 1400, 1.4, i * (0.04 + Math.random() * 0.05));
        }
        break;
      }
      case 'drip': // капель чертога/логов; в длинном зале — с малым эхо
        blip(880, 520, 0.024, 0.1);
        blip(660, 390, 0.013, 0.12, 'sine', null, 0.13);
        if (this._reverbSpace === 'long') blip(880, 520, 0.009, 0.1, 'sine', null, 0.34);
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // СПРИНТ «ЗВУК» п.7: СТИНГЕРЫ — короткие фразы-молнии на события
  // ---------------------------------------------------------------------------

  /**
   * Одноразовый музыкальный акцент ('victory' | 'death' | 'quest' | 'discovery'
   * | 'skill' | 'bossphase' | 'mimic' | 'secret'). Играется в музыкальную шину
   * (общее пространство с темой), не чаще одного в 0.4 с — фразы не дерутся.
   */
  playStinger(name) {
    if (!this._sfxReady()) return;
    const def = STINGERS[name];
    if (!def) return;
    const now = this.context.currentTime;
    if (now < this._stingerAt) return;
    this._stingerAt = now + 0.4;
    for (const [semi, wave, level, at = 0, dur = def.dur] of def.notes) {
      const t = now + at;
      const osc = this.context.createOscillator();
      osc.type = wave;
      osc.frequency.value = note(def.base, semi);
      const env = this.context.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(Math.max(level, 0.0002), t + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(env);
      env.connect(this._musicBus);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
    if (def.noise) this._musicPercHit(def.noise.level, def.noise.f, def.noise.decay);
  }

  /**
   * П.4: пространственная обёртка. Возвращает входной узел, через который звук
   * попадаёт в sfxGain с дистанционным затуханием и стереопанорамой (вперёд/
   * назад по курсу слушателя). null — источника нет, false — слишком далеко.
   */
  _spatialIn(at) {
    if (!at || !this.context) return null;
    const dx = at.x - this._listener.x;
    const dz = at.z - this._listener.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const distGain = 1 / (1 + dist * 0.085);
    if (distGain < 0.05) return false;
    const bearing = Math.atan2(dx, dz);
    const pan = Math.max(-1, Math.min(1, Math.sin(bearing - this._listener.yaw) * 0.8));
    const gainNode = this.context.createGain();
    gainNode.gain.value = distGain;
    const panner = this.context.createStereoPanner();
    panner.pan.value = pan;
    gainNode.connect(panner);
    panner.connect(this.sfxGain);
    return gainNode;
  }

  _sfxReady() {
    return !!this.context && this.context.state === 'running';
  }

  _noiseSource(playbackRate = 1) {
    const source = this.context.createBufferSource();
    source.buffer = this._noiseBuffer;
    source.playbackRate.value = playbackRate;
    return source;
  }

  /**
   * СПРИНТ «ЗВУК» п.8: ШАГИ ПО МАТЕРИАЛУ. Герой слышит, по чему ступает:
   * грибная земля «чвакает», карточный мост гудит деревом, кристаллы звенят,
   * болото хлюпает, пепел хрустит, плиты часовни — пустоватым металлом.
   * surface: 'shroom'|'grass'|'stone'|'wood'|'metal'|'crystal'|'squelch'|'ash'|'dungeon'.
   * intensity — скорость шага (спринт громче). Каждый шаг джиттерится ±15%.
   */
  playFootstep(surface = 'stone', intensity = 1) {
    if (!this._sfxReady()) return;
    const now = this.context.currentTime;
    const vol = Math.min(1.6, Math.max(0.4, intensity));
    const jitter = 0.85 + Math.random() * 0.3;
    const noise = (type, f, q, level, dur, rate = 1, at = 0) => {
      const t = now + at;
      const src = this._noiseSource(rate);
      const flt = this.context.createBiquadFilter();
      flt.type = type; flt.frequency.value = f; flt.Q.value = q;
      const env = this.context.createGain();
      env.gain.setValueAtTime(level, t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(flt); flt.connect(env); env.connect(this.sfxGain);
      src.start(t, Math.random() * 0.5);
      src.stop(t + dur + 0.04);
    };
    const tone = (fa, fb, wave, level, dur, at = 0) => {
      const t = now + at;
      const osc = this.context.createOscillator();
      osc.type = wave;
      osc.frequency.setValueAtTime(fa, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fb), t + dur);
      const env = this.context.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(level, t + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(env); env.connect(this.sfxGain);
      osc.start(t); osc.stop(t + dur + 0.04);
    };

    switch (surface) {
      case 'shroom': // грибная перегнойная земля: мягкое «чвак»
        tone(105, 62, 'sine', 0.05 * vol, 0.09);
        noise('lowpass', 230, 0.7, 0.05 * vol, 0.085);
        break;
      case 'grass': // шелковица Плачущего Леса
        noise('lowpass', 420, 0.6, 0.034 * vol, 0.075);
        noise('highpass', 2800, 0.5, 0.007 * vol, 0.05, 1.4);
        break;
      case 'wood': // карточные мосты над бездной гудят деревом
        tone(165 * jitter, 118, 'sine', 0.048 * vol, 0.05);
        noise('lowpass', 430, 0.8, 0.034 * vol, 0.045);
        break;
      case 'metal': // плиты Кладбища Часов — холодная медь
        noise('bandpass', 1250 * jitter, 1.4, 0.028 * vol, 0.045);
        tone(505 * jitter, 495, 'sine', 0.007 * vol, 0.09);
        break;
      case 'crystal': { // друзы отвечают коротким звоном
        const f = 1150 * jitter;
        tone(f, f * 0.99, 'sine', 0.011 * vol, 0.1);
        noise('highpass', 4200, 0.6, 0.005 * vol, 0.03, 1.6);
        noise('bandpass', 700, 1.2, 0.018 * vol, 0.04);
        break;
      }
      case 'squelch': // Топь глотает и отпускает сапог
        tone(95, 58, 'sine', 0.042 * vol, 0.11);
        noise('lowpass', 190, 0.8, 0.048 * vol, 0.1);
        noise('lowpass', 160, 0.8, 0.03 * vol, 0.07, 0.8, 0.055);
        break;
      case 'ash': // пепел хрустит, как остывшее стекло
        noise('bandpass', 640 * jitter, 1.1, 0.034 * vol, 0.045);
        noise('lowpass', 260, 0.7, 0.03 * vol, 0.1);
        break;
      case 'dungeon': // плиты логов: глуше и с каменным хвостом
        noise('bandpass', 620 * jitter, 1.6, 0.038 * vol, 0.04);
        noise('lowpass', 240, 0.8, 0.04 * vol, 0.07);
        break;
      case 'stone':
      default: // сухая галька пустошей (старый «универсальный» характер)
        noise('bandpass', 720 * jitter, 1.3, 0.034 * vol, 0.04);
        noise('lowpass', 300, 0.8, 0.044 * vol, 0.07);
        break;
    }
  }

  /**
   * СПРИНТ «ЗВУК» п.8: бормотание обитателей. 2–4 «слога»-гласные через
   * bandpass-форманту, фраза может взлететь в вопрос. Позиционно: дальний
   // собеседник бормочет едва слышно и со стороны (см. _spatialIn).
   */
  playMumble(pitch = 1, at = null) {
    if (!this._sfxReady() || this.paused) return;
    const bus = at ? this._spatialIn(at) : null;
    if (bus === false) return;
    const out = bus || this.sfxGain;
    const now = this.context.currentTime;
    const syllables = 2 + ((Math.random() * 3) | 0);
    const rising = Math.random() < 0.4; // вопросительная интонация
    let t = now;
    for (let i = 0; i < syllables; i += 1) {
      const base = (290 + Math.random() * 230) * pitch;
      const f = base * (rising && i === syllables - 1 ? 1.32 : 1 - i * 0.045);
      const dur = 0.055 + Math.random() * 0.08;
      const osc = this.context.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      const formant = this.context.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.value = f * (2.1 + Math.random() * 0.9);
      formant.Q.value = 2.4;
      const env = this.context.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.024 + Math.random() * 0.012, t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(formant);
      formant.connect(env);
      env.connect(out);
      osc.start(t);
      osc.stop(t + dur + 0.03);
      t += dur + 0.035 + Math.random() * 0.09;
    }
  }

  /** Взмах: шум сквозь bandpass, у которого срез летит вверх — свист рассечения. */
  playSwing(pitch = 1, at = null) {
    if (!this._sfxReady()) return;
    const bus = at ? this._spatialIn(at) : null;
    if (bus === false) return;
    const out = bus || this.sfxGain;
    const now = this.context.currentTime;
    const source = this._noiseSource(1.4);
    const filter = this.context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(650 * pitch, now);
    filter.frequency.exponentialRampToValueAtTime(2600 * pitch, now + 0.1);
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(0.19, now + 0.02);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(out);
    source.start(now, Math.random() * 0.4);
    source.stop(now + 0.2);
  }

  /** Попадание: квадратная волна, падающая по питчу, сквозь мягкий клиппинг. */
  playHit(pitch = 1, at = null) {
    if (!this._sfxReady()) return;
    const bus = at ? this._spatialIn(at) : null;
    if (bus === false) return;
    const out = bus || this.sfxGain;
    const now = this.context.currentTime;

    const oscillator = this.context.createOscillator();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(120 * pitch, now);
    oscillator.frequency.exponentialRampToValueAtTime(42 * pitch, now + 0.12);
    const shaper = this.context.createWaveShaper();
    shaper.curve = this._distortionCurve;
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.26, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    oscillator.connect(shaper);
    shaper.connect(envelope);
    envelope.connect(out);
    oscillator.start(now);
    oscillator.stop(now + 0.18);

    const crunch = this._noiseSource(0.9);
    const crunchFilter = this.context.createBiquadFilter();
    crunchFilter.type = 'lowpass';
    crunchFilter.frequency.value = 900;
    const crunchEnvelope = this.context.createGain();
    crunchEnvelope.gain.setValueAtTime(0.14, now);
    crunchEnvelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    crunch.connect(crunchFilter);
    crunchFilter.connect(crunchEnvelope);
    crunchEnvelope.connect(out);
    crunch.start(now, Math.random() * 0.5);
    crunch.stop(now + 0.08);
  }

  /** Рывок: пила, чей питч резко срывается вниз, — синтетический «вжух».
   *  П.6: двухъярусный рывок — обычный перескок звучит глуше (pitch ~0.72),
   *  сильный рывок от артефакта «Крылья Зазеркалья» — полноценный (pitch 1). */
  playDash(pitch = 1) {
    if (!this._sfxReady()) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    oscillator.type = 'sawtooth';
    oscillator.frequency.setValueAtTime(880 * pitch, now);
    oscillator.frequency.exponentialRampToValueAtTime(130 * pitch, now + 0.22);
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.22);
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.001, now);
    envelope.gain.exponentialRampToValueAtTime(0.2, now + 0.015);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    oscillator.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.sfxGain);
    oscillator.start(now);
    oscillator.stop(now + 0.3);
  }

  /** Батут-гриб (п.6): упругий «боинг» — синус взлетает по питчу + мягкий
   *  глухой удар подошвы о шляпку. intensity масштабирует высоту звука. */
  playBounce(intensity = 1, at = null) {
    if (!this._sfxReady()) return;
    const bus = at ? this._spatialIn(at) : null;
    if (bus === false) return;
    const out = bus || this.sfxGain;
    const now = this.context.currentTime;
    const k = Math.max(0.6, Math.min(intensity, 1.8));

    const oscillator = this.context.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(140 * k, now);
    oscillator.frequency.exponentialRampToValueAtTime(340 * k, now + 0.14);
    oscillator.frequency.exponentialRampToValueAtTime(190 * k, now + 0.22);
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    oscillator.connect(envelope);
    envelope.connect(out);
    oscillator.start(now);
    oscillator.stop(now + 0.28);

    const thump = this._noiseSource(0.7);
    const thumpFilter = this.context.createBiquadFilter();
    thumpFilter.type = 'lowpass';
    thumpFilter.frequency.value = 500;
    const thumpEnvelope = this.context.createGain();
    thumpEnvelope.gain.setValueAtTime(0.16, now);
    thumpEnvelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    thump.connect(thumpFilter);
    thumpFilter.connect(thumpEnvelope);
    thumpEnvelope.connect(out);
    thump.start(now, Math.random() * 0.4);
    thump.stop(now + 0.1);
  }

  /** П.10: КРИТИЧЕСКИЙ УДАР — яркий металлический «крак»: высокий квадрат,
   *  срывающийся вниз, плюс шипящий шумовой щелчок. Кладётся поверх playHit. */
  playCrit(at = null) {
    if (!this._sfxReady()) return;
    const bus = at ? this._spatialIn(at) : null;
    if (bus === false) return;
    const out = bus || this.sfxGain;
    const now = this.context.currentTime;

    const oscillator = this.context.createOscillator();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(1900, now);
    oscillator.frequency.exponentialRampToValueAtTime(340, now + 0.09);
    const shaper = this.context.createWaveShaper();
    shaper.curve = this._distortionCurve;
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.2, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    oscillator.connect(shaper);
    shaper.connect(envelope);
    envelope.connect(out);
    oscillator.start(now);
    oscillator.stop(now + 0.14);

    const snap = this._noiseSource(1.7);
    const snapFilter = this.context.createBiquadFilter();
    snapFilter.type = 'highpass';
    snapFilter.frequency.value = 2600;
    const snapEnvelope = this.context.createGain();
    snapEnvelope.gain.setValueAtTime(0.13, now);
    snapEnvelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    snap.connect(snapFilter);
    snapFilter.connect(snapEnvelope);
    snapEnvelope.connect(out);
    snap.start(now, Math.random() * 0.3);
    snap.stop(now + 0.08);
  }

  /** П.10: ПАРИРОВАНИЕ — длинный звон встреченной стали (две гармоники,
   *  треугольная волна с долгим хвостом). Отличается от обычного удара тем,
   *  что не «бьёт», а «поёт» — игрок узнает тайминг зажмуренным ухом. */
  playParry() {
    if (!this._sfxReady()) return;
    const now = this.context.currentTime;
    for (const [frequency, level, duration] of [[2420, 0.16, 0.75], [3630, 0.09, 0.5]]) {
      const oscillator = this.context.createOscillator();
      oscillator.type = 'triangle';
      oscillator.frequency.value = frequency * (0.998 + Math.random() * 0.004);
      const envelope = this.context.createGain();
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.exponentialRampToValueAtTime(level, now + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(envelope);
      envelope.connect(this.sfxGain);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.05);
    }
  }

  /** П.9: «голос» печатающегося текста — сухой квадратный блип, как в
   *  Undertale. pitch задаёт тембр собеседника (низкий/высокий голос). */
  playDialogueBlip(pitch = 1) {
    if (!this._sfxReady()) return;
    if (this.paused) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    oscillator.type = 'square';
    const wobble = 0.94 + Math.random() * 0.12;
    oscillator.frequency.value = (680 + Math.random() * 80) * pitch * wobble;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2400;
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.06, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    oscillator.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.sfxGain);
    oscillator.start(now);
    oscillator.stop(now + 0.06);
  }

  /** П.7: смена оружия колесом мыши — два сухих металлических тика. */
  playWeaponSwitch() {
    if (!this._sfxReady()) return;
    const now = this.context.currentTime;
    for (const [freq, delay] of [[1800, 0], [2600, 0.045]]) {
      const source = this._noiseSource(1.6);
      const filter = this.context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 3.2;
      filter.frequency.value = freq;
      const envelope = this.context.createGain();
      envelope.gain.setValueAtTime(0.0001, now + delay);
      envelope.gain.exponentialRampToValueAtTime(0.14, now + delay + 0.008);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.06);
      source.connect(filter);
      filter.connect(envelope);
      envelope.connect(this.sfxGain);
      source.start(now + delay, Math.random() * 0.3);
      source.stop(now + delay + 0.08);
    }
  }

  /** Телепорт/Сдвиг: короткий глиссандо-«вздох» вверх. */
  playBlink() {
    if (!this._sfxReady()) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(320, now);
    oscillator.frequency.exponentialRampToValueAtTime(1960, now + 0.16);
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(0.16, now + 0.02);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    oscillator.connect(envelope);
    envelope.connect(this.sfxGain);
    oscillator.start(now);
    oscillator.stop(now + 0.3);
  }

  dispose() {
    if (this._bellTimer) clearTimeout(this._bellTimer);
    if (this._musicTimer) clearTimeout(this._musicTimer);
    if (this._bioTimer) { clearTimeout(this._bioTimer); this._bioTimer = null; }
    for (const node of this._droneNodes) {
      if (node.stop) try { node.stop(); } catch { /* уже остановлен */ }
      node.disconnect?.();
    }
    this._droneNodes.length = 0;
    // биомные слои: останавливаем источники/LFO и отсоединяем всё
    for (const key of Object.keys(this._bioLayers)) {
      const layer = this._bioLayers[key];
      for (const node of Object.values(layer)) {
        if (node?.stop) try { node.stop(); } catch { /* уже остановлен */ }
        node?.disconnect?.();
      }
      delete this._bioLayers[key];
    }
    this._rainSource?.stop?.();
    this.context?.close();
    this.context = null;
    this.ambientRunning = false;
  }
}
