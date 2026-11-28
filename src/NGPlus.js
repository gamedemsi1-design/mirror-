// FILE: src/NGPlus.js
// П.1: «ВТОРОЕ ЗА СТЕКЛОМ» — новый круг (NG+) после любой концовки.
// Модуль чистый (без импортов), чтобы его могли тянуть и NPC (множитель HP
// врагов), и main (поток запуска/сохранения эха) без циклических зависимостей.
//
// ПЕРЕБАЛАНС NG+ (пожелание «перебалансировать круги»):
// - Здоровье врагов больше не взлетает по +50%/круг с первого же захода —
//   плавные +35%, потолок 2.75× на пятом (старт круга перестал быть стеной);
// - урон врагов скромнее (до +60% на шестом), зато враги ХОДЯТ быстрее
//   (speedMult до +25%) — круг давит темпом, а не губкой урона;
// - Кролик чутче с каждым кругом: порог рассудка 30 → 35 → 40;
// - добыча щедрее (lootMult до ×2): круг должен ПЛАТИТЬ за свою злость;
// - у каждого круга свой ЗАКОН КРУГА: уникальный оттенок неба/тумана
//   (main тонирует палитру каждый кадр) и ДАР КРУГА — артефакт, который
//   въезжает в инвентарь вместе с багажом (см. NG_CYCLE_LAWS ниже).

const ECHO_KEY = 'mirror_prison_echo';
const CARRY_KEY = 'mirror_prison_ng_carry';

/** Законы Кругов: оттенок мира + артефакт-дар + человекочитаемое описание. */
export const NG_CYCLE_LAWS = [
  {
    name: 'Фиолетовая Дымка',
    tint: 0x8a5cf6,
    gift: 'mirror_seed',
    desc: 'небо подёрнуто фиолетом; добыча щедрее, враги живучее',
  },
  {
    name: 'Бирюзовое Стекло',
    tint: 0x3fd8c0,
    gift: 'still_minute',
    desc: 'туман цвета чистой бирюзы; враги заметно резве',
  },
  {
    name: 'Янтарный Закон',
    tint: 0xe8a33f,
    gift: 'guest_heart',
    desc: 'мир тонуло согрет янтарём; Кролик слышит тебя дальше',
  },
];

export const NG = {
  cycle: 0, // 0 — обычная игра; 1..N — круг «За Стеклом»

  /** Множитель здоровья врагов: плавные +35% за круг, потолок ×2.75 на 5-м. */
  hpMult() {
    return this.cycle <= 0 ? 1 : 1 + 0.35 * Math.min(this.cycle, 5);
  },
  /** Множитель урона врагов: +10% за круг, потолок ×1.6 на 6-м. */
  dmgMult() {
    return this.cycle <= 0 ? 1 : 1 + 0.1 * Math.min(this.cycle, 6);
  },
  /** Множитель скорости врагов: +5% за круг, потолок ×1.25 (NPC.js). */
  speedMult() {
    return this.cycle <= 0 ? 1 : 1 + 0.05 * Math.min(this.cycle, 5);
  },
  /** Множитель добычи с убийств: +20% за круг, потолок ×2 (main.js). */
  lootMult() {
    return this.cycle <= 0 ? 1 : 1 + 0.2 * Math.min(this.cycle, 5);
  },
  /** Порог рассудка, зовущий Кролика: 30 → 35 → 40 на 3-м+ круге. */
  nemesisThreshold() {
    if (this.cycle <= 0) return 30;
    return 30 + 5 * Math.min(this.cycle, 2);
  },
  /** Закон текущего круга (по кругу из трёх). На 0-м круге — null. */
  cycleLaw() {
    if (this.cycle <= 0) return null;
    return NG_CYCLE_LAWS[(this.cycle - 1) % NG_CYCLE_LAWS.length];
  },
  /** Оттенок неба/тумана текущего круга (hex); 0-й круг — базовый мир. */
  cycleTintHex() {
    return this.cycleLaw()?.tint ?? 0xffffff;
  },
};

// П.10: СЛОЖНОСТЬ ЗАЗЕРКАЛЬЯ. Выбирается в настройках, читается без
// импорта main (NPC тянет множитель урона; main — голод/кулдаун Кролика).
export const Difficulty = {
  key: 'normal', // 'easy' | 'normal' | 'ruthless'
  enemyDamage() {
    return this.key === 'easy' ? 0.75 : this.key === 'ruthless' ? 1.3 : 1;
  },
  hunger() {
    return this.key === 'easy' ? 0.8 : this.key === 'ruthless' ? 1.3 : 1;
  },
  nemesisCooldown() {
    return this.key === 'easy' ? 120 : this.key === 'ruthless' ? 60 : 90;
  },
  label() {
    return this.key === 'easy' ? 'ТЕРПИМОЕ ЗАЗЕРКАЛЬЕ' : this.key === 'ruthless' ? 'БЕЗЖАЛОСТНОЕ ЗАЗЕРКАЛЬЕ' : 'ОБЫЧНОЕ ЗАЗЕРКАЛЬЕ';
  },
};

/** Сколько эх (пройденных финалов) накопил игрок за всё время. */
export function loadEcho() {
  try {
    return Math.max(0, parseInt(localStorage.getItem(ECHO_KEY) ?? '0', 10) || 0);
  } catch {
    return 0;
  }
}

export function saveEcho(count) {
  try {
    localStorage.setItem(ECHO_KEY, String(Math.max(0, count | 0)));
  } catch {
    /* приватный режим — эхо проживёт одну сессию */
  }
}

/** Багаж нового круга: навыки, статы и артефакты уходят с игроком за стекло. */
export function stashCarry(payload) {
  try {
    localStorage.setItem(CARRY_KEY, JSON.stringify(payload ?? null));
  } catch {
    /* см. выше */
  }
}

export function takeCarry() {
  try {
    const raw = localStorage.getItem(CARRY_KEY);
    localStorage.removeItem(CARRY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
