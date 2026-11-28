// FILE: src/GameState.js
// RPG-РАСШИРЕНИЕ: единое состояние игры.
//
// Здесь живёт ВСЁ, что должно переживать перезагрузку страницы:
// статы, навыки, ресурсы, репутация фракций, квестовое состояние, выборы
// осколков, дневник Королевы, достижения, голод/усталость, время суток,
// погода, счётчики убийств, открытые места, мировые флаги концовок.
//
// GameState НЕ знает о Three.js/Cannon. Это чистые сериализуемые данные
// + доменная логика (репутация, достижения). Сохранение/загрузка —
// LocalStorage, JSON-пейлоад собирается здесь (player/world дополняют его
// своими секциями через callbacks из main.js).

export const SAVE_VERSION = 3;
export const SAVE_SLOTS = [1, 2, 3];
const SLOT_PREFIX = 'mirrorPrison_save_slot_';
const AUTOSAVE_KEY = 'mirrorPrison_autosave';

// -----------------------------------------------------------------------------
// ФРАКЦИИ И РЕПУТАЦИЯ
// -----------------------------------------------------------------------------

export const FACTIONS = {
  crimsonCourt: { name: 'Красный Двор', color: '#e04b63' },
  hatters: { name: 'Гильдия Шляпников', color: '#c9a35f' },
  timekeepers: { name: 'Хранители Времени', color: '#59f2d6' },
  shards: { name: 'Осколки', color: '#b26bff' },
  queen: { name: 'Королева', color: '#ffb7d2' },
};

// Пороги репутации и то, что они открывают (текст для уведомлений/экрана).
export const REP_TIERS = [
  {
    value: 30,
    label: 'Терпимость',
    boons: {
      crimsonCourt: 'Патрули Красного Двора не нападают первыми.',
      hatters: 'Скидка 30% у всех Шляпников.',
      timekeepers: 'Сгусток мысли удерживает врагов маленькими вдвое дольше.',
      shards: 'Святыни Осколков дают больше Слёз.',
      queen: 'Королевский Гонец начнёт искать тебя у зеркал.',
    },
  },
  {
    value: 60,
    label: 'Доверие',
    boons: {
      crimsonCourt: 'Красные патрули делятся Кровью добычи (доп. дроп).',
      hatters: 'У Шляпников появляются Осколки Памяти в продаже.',
      timekeepers: 'Сдвиг телепорта доступен без навыка (единожды в бой): нет. Вместо этого: Хранители делятся Шестернями.',
      shards: 'Доступен призыв союзника-осколка [G].',
      queen: 'Королева выслушает тебя в финале (мирный путь).',
    },
  },
  {
    value: 90,
    label: 'Преданность',
    boons: {
      crimsonCourt: 'Красный Двор считает тебя своим: +1 Кровь за патруль.',
      hatters: 'Дар Гильдии: +1 Шестерня при каждой покупке.',
      timekeepers: 'Время щадит тебя: урон от падения в бездну -50%.',
      shards: 'Союзник-осколок призывается усиленным.',
      queen: 'Королева готова принять наследника (финал «Наследник»).',
    },
  },
];

export function repTierFor(value) {
  let tier = null;
  for (const t of REP_TIERS) if (value >= t.value) tier = t;
  return tier;
}

// -----------------------------------------------------------------------------
// ДОСТИЖЕНИЯ
// -----------------------------------------------------------------------------

export const ACHIEVEMENTS = {
  first_blood: { name: 'Первая кровь', desc: 'Убей первого врага.' },
  hunter_sssha: { name: 'Красная жатва', desc: 'Убей 25 врагов.' },
  butchers_dozen: { name: 'Сотня разбитых отражений', desc: 'Убей 100 врагов.' },
  diarist: { name: 'Читатель её мыслей', desc: 'Собери все 7 страниц Дневника Королевы.' },
  delver: { name: 'Спелеолог бездны', desc: 'Зачисти 4 глубоких подземелья.' },
  crown_breaker: { name: 'Разрушитель короны', desc: 'Одолей Королеву Зеркал.' },
  untouched: { name: 'Ни трещины', desc: 'Пройди игру ни разу не умерев (проверяется в финале).' },
  artisan: { name: 'Мастер на все станки', desc: 'Создай предмет на каждой из трёх станций.' },
  ascetic: { name: 'Аскет рассудка', desc: 'Доведи любой стат до 20.' },
  master_path: { name: 'Путь до конца', desc: 'Изучи всю ветку навыков.' },
  diplomat: { name: 'Зеркальный дипломат', desc: 'Достигни 60 репутации с любой фракцией.' },
  fed_and_rested: { name: 'Банкет после сна', desc: 'Поеш и поспи у очага.' },
  field_guide: { name: 'Полевой естествоиспытатель', desc: 'Запиши четырёх существ в бестиарий [N].' },
};

// -----------------------------------------------------------------------------
// ДНЕВНИК КОРОЛЕВЫ (7 страниц лора)
// -----------------------------------------------------------------------------

export const DIARY_PAGES = {
  page1: {
    name: 'Страница I — О зеркале',
    text: '«Они спрашивают, почему я разбила зеркало. Как будто я хотела. Зеркало смотрело на меня слишком честно, а королева не должна видеть себя честно больше одного раза в день. Я была нетерпелива. Я ударила первой.»',
  },
  page2: {
    name: 'Страница II — О партии',
    text: '«Шахматисты умерли, и я осталась играть одна. Партия против самой себя — единственная партия, которую нельзя выиграть, но проигрывает в ней всегда мир вокруг. Белые мои. Чёрные тоже мои. Поле — твоё.»',
  },
  page3: {
    name: 'Страница III — О Кролике',
    text: '«Кролик приходит, когда я забываю, который час. Он не мой слуга, он мой будильник. Он крадёт моё время и прячет его в карманах тех, кто слишком долго смотрит в бездну. Как ты, читатель. Как ты.»',
  },
  page4: {
    name: 'Страница IV — О Шляпниках',
    text: '«Я продала шляпникам своё прошлое оптом — тридцать лет за раз. Они говорят, время — честная валюта. Врут. Валюта эта честна ровно настолько, насколько у продавца хватает смелости не смотреть на курс.»',
  },
  page5: {
    name: 'Страница V — О саде',
    text: '«Садовник просил мёртвую землю, и я отдала ему Лес. Теперь деревья плачут кровью, а он называет это цветением. Желание, исполненное королевой, — это желание, испорченное до конца.»',
  },
  page6: {
    name: 'Страница VI — Об осколках',
    text: '«В трёх самых больших осколках зеркала — три мне. Та, что хотела. Та, что помнила. Та, что знала правду. Собери их — и решай, кто из нас здесь настоящая. Я голосую за ту, что держит эту страницу.»',
  },
  page7: {
    name: 'Страница VII — О двери',
    text: '«Дверь есть. Я видела её в дне колодца, в зубье шестерни, в твоей ладони, чужак. Но дверь открывается только ладонью, которая помнит всё моё имя. Прочти меня целиком — и, может быть, проснёмся обе.»',
  },
};

// -----------------------------------------------------------------------------
// СОСТОЯНИЕ
// -----------------------------------------------------------------------------

export class GameState {
  constructor() {
    // --- ХАРАКТЕРИСТИКИ (6 статов) ---
    this.stats = {
      strength: 10,
      agility: 10,
      endurance: 10,
      sanity: 10,
      willpower: 10,
      intelligence: 10,
    };
    // Навыки: ранг ветки 0..5 (цепочка).
    this.skills = { blade: 0, mage: 0, rogue: 0 };
    // Ресурсы (новые валюты мира).
    this.resources = { blood: 0, crystals: 0, ash: 0, heart: 0, tear: 0, gears: 0, shards: 2 };

    // --- ФРАКЦИИ ---
    this.reputation = { crimsonCourt: 12, hatters: 12, timekeepers: 12, shards: 12, queen: 0 };

    // --- КВЕСТЫ ---
    this.quests = {};      // id -> { stage, progress, done, failed }
    this.questFlags = {};  // влияние на финал: произвольные флаги квестов
    this.shardChoices = {}; // desire/time/truth -> 'given'|'broken'|'stolen'|'accepted'|'rejected'

    // --- КОЛЛЕКЦИИ ---
    this.achievements = {};  // id -> timestamp (playTime)
    this.diaryPages = [];    // собранные pageN

    // --- ТЕЛО ---
    this.hunger = 0;    // 0..100 (0 = сыт)
    this.fatigue = 0;   // 0..100 (0 = бодр)

    // --- МИР / ВРЕМЯ ---
    this.timeOfDay = 10;      // часы 0..24
    this.weather = 'clear';   // clear | rain | fog | storm
    this.weatherTimer = 140;  // до смены погоды, секунды
    this.playTime = 0;
    this.deaths = 0;
    this.altarCooldown = 0;

    // --- ПРОГРЕСС ---
    this.kills = { patrol: 0, dungeon: 0, total: 0 };
    this.bossesKilled = {};   // bossKey -> true
    this.dungeonsCleared = {}; // dungeonId -> true
    this.discovered = [];      // POI для карты: { id, type, x, z, label }
    this.visitedChunks = {};   // 'cx|cz' -> true (туман войны карты)
    this.crafted = {};         // recipeId -> true (одноразовые рецепты)
    this.craftedStations = {}; // 'forge'|'alchemy'|'clockwork' -> true
    this.flags = {};           // произвольные мировые флаги (концовки и пр.)
    this.bestiary = [];        // НАКАТ: id встреченных врагов (бестиарий [N])
    this.landmarkChests = {};  // НАКАТ: вскрытые схроны достопримечательностей
  }

  /** Записать врага в бестиарий (один раз). */
  noteBestiary(id) {
    if (!id || this.bestiary.includes(id)) return false;
    this.bestiary.push(id);
    return true;
  }

  // ---------------------------------------------------------------------------
  // РЕСУРСЫ
  // ---------------------------------------------------------------------------

  addResource(id, amount) {
    if (!(id in this.resources)) this.resources[id] = 0;
    this.resources[id] = Math.max(0, Math.round(this.resources[id] + amount));
  }

  canAfford(cost) {
    for (const id in cost) {
      if ((this.resources[id] ?? 0) < cost[id]) return false;
    }
    return true;
  }

  spend(cost) {
    if (!this.canAfford(cost)) return false;
    for (const id in cost) this.addResource(id, -cost[id]);
    return true;
  }

  // ---------------------------------------------------------------------------
  // РЕПУТАЦИЯ
  // ---------------------------------------------------------------------------

  /**
   * Меняет репутацию фракции с клампом 0..100.
   * @returns {{ value:number, upTo:string|null, downTo:string|null }} —
   * метки порога, если пересекли 30/60/90 (для тостов и разблокировок).
   */
  changeReputation(faction, delta) {
    if (!(faction in this.reputation)) return { value: 0, upTo: null, downTo: null };
    const before = this.reputation[faction];
    const tierBefore = repTierFor(before)?.value ?? 0;
    const after = Math.max(0, Math.min(100, before + delta));
    this.reputation[faction] = after;
    const tierAfter = repTierFor(after)?.value ?? 0;

    let upTo = null;
    let downTo = null;
    if (tierAfter > tierBefore) {
      upTo = repTierFor(after)?.label ?? null;
      if (tierAfter >= 60) this.grantAchievement('diplomat');
    } else if (tierAfter < tierBefore) {
      downTo = repTierFor(after)?.label ?? null;
    }
    return { value: after, upTo, downTo };
  }

  // ---------------------------------------------------------------------------
  // ДОСТИЖЕНИЯ
  // ---------------------------------------------------------------------------

  grantAchievement(id) {
    if (!ACHIEVEMENTS[id] || this.achievements[id] !== undefined) return null;
    this.achievements[id] = Math.round(this.playTime);
    return ACHIEVEMENTS[id];
  }

  addDiaryPage(id) {
    if (!DIARY_PAGES[id] || this.diaryPages.includes(id)) return false;
    this.diaryPages.push(id);
    return true;
  }

  addDiscovery(poi) {
    if (this.discovered.some((d) => d.id === poi.id)) return false;
    this.discovered.push({ id: poi.id, type: poi.type, x: Math.round(poi.x), z: Math.round(poi.z), label: poi.label });
    return true;
  }

  // ---------------------------------------------------------------------------
  // СЕРИАЛИЗАЦИЯ / СОХРАНЕНИЯ
  // ---------------------------------------------------------------------------

  serialize() {
    // Копия только сериализуемых данных — без функций и ссылок.
    return JSON.parse(JSON.stringify({
      stats: this.stats,
      skills: this.skills,
      resources: this.resources,
      reputation: this.reputation,
      quests: this.quests,
      questFlags: this.questFlags,
      shardChoices: this.shardChoices,
      achievements: this.achievements,
      diaryPages: this.diaryPages,
      hunger: this.hunger,
      fatigue: this.fatigue,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      weatherTimer: this.weatherTimer,
      playTime: this.playTime,
      deaths: this.deaths,
      kills: this.kills,
      bossesKilled: this.bossesKilled,
      dungeonsCleared: this.dungeonsCleared,
      discovered: this.discovered,
      visitedChunks: this.visitedChunks,
      crafted: this.crafted,
      craftedStations: this.craftedStations,
      flags: this.flags,
      bestiary: this.bestiary,
      landmarkChests: this.landmarkChests,
      altarCooldown: this.altarCooldown,
    }));
  }

  /** Загружает данные из plain-объекта (без проверок глубокой схемы, но с merge дефолта). */
  load(data) {
    if (!data || typeof data !== 'object') return false;
    const fresh = new GameState();
    for (const key of Object.keys(fresh)) {
      if (data[key] === undefined || data[key] === null) continue;
      if (Array.isArray(fresh[key])) {
        // Массивы (дневник, открытия) восстанавливаются как массивы-копии —
        // спред {...array} превратил бы их в объекты со строковыми ключами.
        this[key] = Array.isArray(data[key]) ? [...data[key]] : [];
      } else if (typeof fresh[key] === 'object' && typeof data[key] === 'object') {
        this[key] = { ...fresh[key], ...data[key] };
        // Вложенные группы восстанавливаем аккуратно.
        if (key === 'kills') this[key] = { patrol: 0, dungeon: 0, total: 0, ...data[key] };
      } else {
        this[key] = data[key];
      }
    }
    return true;
  }
}

// -----------------------------------------------------------------------------
// ПЕЙЛОАДЫ СОХРАНЕНИЙ (LocalStorage)
// Пейлоад = { version, savedAt, gameState, player, world }
// world = { eatenGlow:[], openedChests:[], queue:null } — мир перегенерируется
// из сида, сохраняются только мутации детерминированного состояния.
// -----------------------------------------------------------------------------

function slotKey(slot) {
  return slot === 'auto' ? AUTOSAVE_KEY : `${SLOT_PREFIX}${slot}`;
}

export function savePayload(slot, payload) {
  try {
    payload.version = SAVE_VERSION;
    payload.savedAt = Date.now();
    localStorage.setItem(slotKey(slot), JSON.stringify(payload));
    return true;
  } catch (error) {
    console.warn('[GameState] Сохранение не удалось:', error);
    return false;
  }
}

export function loadPayload(slot) {
  try {
    const raw = localStorage.getItem(slotKey(slot));
    if (!raw) return null;
    const payload = JSON.parse(raw);
    if (!payload || payload.version !== SAVE_VERSION) return null; // миграций нет: несовместимые сейвы честно игнорируем
    return payload;
  } catch (error) {
    console.warn('[GameState] Загрузка не удалась:', error);
    return null;
  }
}

/**
 * БАГ-ФИКС №19: заглянуть в слот, НЕ трогая версии. loadPayload() на чужой
 * версии возвращает null — неотличимо от «слот пуст», и игроку врали, что
 * зеркало ничего не хранило. Сюда смотрит main.loadFromSlot для честного
 * сообщения «сохранение устарело». Возвращает номер версии или null.
 */
export function peekSlotVersion(slot) {
  try {
    const raw = localStorage.getItem(slotKey(slot));
    if (!raw) return null;
    const payload = JSON.parse(raw);
    return typeof payload?.version === 'number' ? payload.version : 0;
  } catch {
    return null;
  }
}

export function deletePayload(slot) {
  try {
    localStorage.removeItem(slotKey(slot));
  } catch { /* localStorage недоступен */ }
}

export function listSaves() {
  const result = [];
  for (const slot of [...SAVE_SLOTS, 'auto']) {
    const payload = loadPayload(slot);
    result.push({
      slot,
      exists: !!payload,
      savedAt: payload?.savedAt ?? 0,
      playTime: payload?.gameState?.playTime ?? 0,
    });
  }
  return result;
}
