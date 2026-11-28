// FILE: src/Player.js
// Физический third-person controller. Версия 3 отделяет направление камеры от
// положения камеры: центр экрана теперь является настоящим направлением взгляда,
// а не точкой на собственной спине героя. Поэтому движение, клинок и магия
// читают один и тот же aim vector.

import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CollisionGroups } from './Engine.js';
import { computeModifiers } from './Skills.js';

/**
 * РЕЕСТР ПРЕДМЕТОВ — единственный источник правды об экипировке.
 * UI.js импортирует его для рендера списка, World.js — для имён пикапов.
 * Проклятие (curse) — это текст-предупреждение; сами штрафы реализованы
 * в боевых методах Player'а и НЕ читаются из данных: механику проклятия
 * нельзя «забыть отобразить», она вшита в код рядом с честным описанием.
 *
 * RPG-СЛОИ предметов:
 * - slot 'weapon'  — поле damage: базовый урон (умножается модификаторами);
 * - slot 'armor'   — поле damageTaken: множитель входящего урона;
 * - slot 'consumable' — активируется кнопкой ИСПОЛЬЗОВАТЬ (useItem), расходуется;
 * - slot 'artifact'   — пассивка: полежал в инвентаре — работает (computeModifiers).
 */
export const ITEMS = {
  // СТАРТОВЫЙ КЛИНОК (нават «два оружия», пожелание п.7): вечен, туп, но
  // почти не пьёт выносливость. Никогда не покидает инвентарь; колесо мыши
  // меняет его на единственное «особое» оружие (второй слот, всего два).
  butter_knife: {
    slot: 'weapon',
    damage: 7,
    lightCost: 6,
    name: 'Перочинный нож',
    description: 'Тюремная реликвия: туп, лёгок, верен. Взмах стоит всего 6 выносливости.',
    curse: null,
  },
  mirror_sword: {
    slot: 'weapon',
    damage: 18,
    lightCost: 12,
    name: 'Зеркальный клинок',
    description: 'Осколок правды. Честные 18 урона без сюрпризов. Ждёт тебя в схроне Приюта.',
    curse: null,
  },
  // --- ОСОБОЕ ОРУЖИЕ СХРОНОВ (второй слот; у каждого — свой характер) ---
  weeping_spear: {
    slot: 'weapon',
    damage: 20,
    lightCost: 12,
    reach: 1.45,
    name: 'Плачущее копьё',
    description: 'Урон 20. Древко из застывшей слезы: бьёт на 45% дальше обычного клинка.',
    curse: null,
  },
  gear_foil: {
    slot: 'weapon',
    damage: 13,
    lightCost: 9,
    speedMult: 0.62,
    name: 'Шестерёнчатая рапира',
    description: 'Урон 13. Заводной пружинный запал: взмахи и перезарядка на треть быстрее.',
    curse: null,
  },
  prism_shard: {
    slot: 'weapon',
    damage: 21,
    lightCost: 14,
    critMult: 2.7,
    name: 'Призматический осколок',
    description: 'Урон 21. Грань знает, где больнее: криты бьют в ×2.7 вместо ×2.',
    curse: null,
  },
  dream_shiv: {
    slot: 'weapon',
    damage: 11,
    lightCost: 7,
    name: 'Сонный рыдаль',
    description: 'Урон 11. 35% ударов оставляют неспящую рану: кровотечение 4 секунды.',
    curse: null,
  },
  ash_maul: {
    slot: 'weapon',
    damage: 33,
    lightCost: 18,
    heavyCostExtra: 12,
    heavyMult: 1.28,
    name: 'Угольный молот',
    description: 'Урон 33. Тяжёлая атака сокрушительна (+28%), но пьёт на 12 выносливости больше.',
    curse: null,
  },
  prisoner_rags: {
    slot: 'armor',
    name: 'Лохмотья узника',
    description: 'Не греют и не защищают, зато не мешают колдовать.',
    curse: null,
  },
  flamingo_hammer: {
    slot: 'weapon',
    damage: 45,
    name: 'Фламинго-молот',
    description: 'Урон x2.5 от клинка. Королева одобрила бы этот крокет.',
    curse: 'Голоден: при каждом взмахе 20% шанс укусить владельца (-5 плоти).',
  },
  straitjacket: {
    slot: 'armor',
    damageTaken: 0.2,
    name: 'Смирительная рубашка',
    description: 'Поглощает 80% входящего урона. Очень уютная.',
    curse: 'Руки стянуты за спиной: магия [F] недоступна.',
  },

  // --- КУЗНЕЧНОЕ (крафт, Кузница Зеркал) ---
  blood_saber: {
    slot: 'weapon',
    damage: 22,
    name: 'Кровавый клинок',
    description: 'Урон 22. Пьёт чужую плоть: 15% нанесённого урона возвращается здоровьем.',
    curse: null,
  },
  chrono_edge: {
    slot: 'weapon',
    damage: 16,
    name: 'Часовой клинок',
    description: 'Урон 16. Тикает в такт ударам: атаки на 15% быстрее (пассивно).',
    curse: null,
  },
  crimson_greataxe: {
    slot: 'weapon',
    damage: 30,
    name: 'Багровый палач',
    description: 'Урон 30. Тяжёлая атака бьёт x3, но стоит на 10 выносливости дороже.',
    curse: null,
  },
  gear_plate: {
    slot: 'armor',
    damageTaken: 0.65,
    name: 'Панцирь Шестерёнок',
    description: 'Броня: входящий урон снижен на 35%. Внутри скребётся что-то стеклянное.',
    curse: null,
  },
  swamp_cloak: {
    slot: 'armor',
    damageTaken: 0.85,
    name: 'Плащ из спор',
    description: 'Броня: урон -15%, а враги замечают тебя на расстоянии на четверть ближе.',
    curse: null,
  },

  // --- АЛХИМИЯ (расходники) ---
  blood_wine: {
    slot: 'consumable',
    name: 'Кровавое вино',
    description: 'Использовать: +35 Плоти. Кислое. Мстительное.',
    curse: null,
  },
  tear_solution: {
    slot: 'consumable',
    name: 'Раствор слёз',
    description: 'Использовать: +40 Рассудка. Пить до рассвета.',
    curse: null,
  },
  dream_bread: {
    slot: 'consumable',
    name: 'Хлеб снов',
    description: 'Использовать: голод −50, усталость −30. Мягкий, как отговорка.',
    curse: null,
  },
  ash_flask: {
    slot: 'consumable',
    name: 'Пепельная склянка',
    description: 'Использовать: взрыв бьёт всех врагов в 6 м на 40 урона.',
    curse: null,
  },

  // --- АРТЕФАКТЫ (пассивные трофеи боссов/квестов) ---
  wheel_fate: {
    slot: 'artifact',
    name: 'Колесо судьбы',
    description: 'Пассивно: атаки на 12% быстрее. Время считает чужие жизни за тебя.',
    curse: null,
  },
  sign_betrayal: {
    slot: 'artifact',
    name: 'Знак измены',
    description: 'Пассивно: +20% к шансу крита. Принимается в аду за пропуск.',
    curse: null,
  },
  ash_crown: {
    slot: 'artifact',
    name: 'Корона пепла',
    description: 'Пассивно: +25 к максимуму Выносливости. Лёгкая, как город.',
    curse: null,
  },
  truth_prism: {
    slot: 'artifact',
    name: 'Призма истины',
    description: 'Пассивно: +25% к урону магии. Показывает удары до их задумки.',
    curse: null,
  },
  heart_bog: {
    slot: 'artifact',
    name: 'Сердце Топи',
    description: 'Пассивно: регенерация плоти +1 в секунду. Бьётся медленнее твоего.',
    curse: null,
  },
  // Ключ к Стеклянному Разгону (пожелание п.6): награда Пепельной Обители.
  // Пока артефакт в инвентаре, рывок [SHIFT]x2 становится «неоновым» —
  // длиннее, быстрее и с фирменным шлейфом-призраком.
  mirror_wings: {
    slot: 'artifact',
    name: 'Крылья Отражённого Полёта',
    description: 'Пассивно: рывок превращается в Стеклянный Разгон — длиннее, быстрее, с неоновым шлейфом-призраком.',
    curse: null,
  },

  // П.12: дар Финальной Королевы (диалог «Отдай мою кровь кузнице стекла»).
  // Честный высокий урон, оплаченный собственной плотью: каждый взмах
  // выпивает 1 Плоти, но никогда не опускает её ниже 5 (клинок жаден,
  // но не убийца своего хозяина). Приём [C] — «Кровавый обет».
  cursed_blade: {
    slot: 'weapon',
    damage: 34,
    lightCost: 13,
    name: 'Чёрное Лезвие',
    description: 'Урон 34. Каждый твой удар выпивает 1 Плоти (не ниже 5). Его рана не лжёт никогда.',
    curse: 'Жаждет: каждый удар по врагу стоит 1 Плоти владельцу.',
  },

  // П.9: трофей первой потайной ниши. Печать режет стоимость рывка —
  // подземная тишина учит экономить силы.
  echo_seal: {
    slot: 'artifact',
    name: 'Печать Эха',
    description: 'Пассивно: рывок стоит на 8 выносливости дешевле. Вырезана из шагов, которых никто не слышал.',
    curse: null,
  },
  // П.12: трофей ОХОТЫ НА КРОЛИКА — выиграй у безумия, не умирая ни разу.
  hare_foot: {
    slot: 'artifact',
    name: 'Лапка вечного опоздания',
    description: 'Пассивно: восстановление выносливости на 20% быстрее. Тикает в такт тому, кто её выиграл.',
    curse: null,
  },

  // П.8: АРЕНЫ ПОДЗЕМЕЛИЙ — трофей первой пройденной пентаграммы.
  champion_token: {
    slot: 'artifact',
    name: 'Жетон Чемпиона Пентаграмм',
    description: 'Пассивно: +12% к урону клинка. Три волны подряд не солгали насчёт тебя.',
    curse: null,
  },

  // NG+ ПЕРЕБАЛАНС: ДАРЫ КРУГОВ — каждый заход «За Стекло» везёт свой
  // артефакт (Законы Кругов в NGPlus.js). По кругу из трёх: 1→зерно,
  // 2→минута, 3→сердце, дальше снова.
  mirror_seed: {
    slot: 'artifact',
    name: 'Зерно Зеркала',
    description: 'Пассивно: +10% к урону клинка. Проросло сквозь круги, как сквозь трещину.',
    curse: null,
  },
  still_minute: {
    slot: 'artifact',
    name: 'Остановленная Минута',
    description: 'Пассивно: приёмы оружия [C] перезаряжаются на 30% быстрее. Она никогда не кончается.',
    curse: null,
  },
  guest_heart: {
    slot: 'artifact',
    name: 'Сердце Гостья',
    description: 'Пассивно: +30 к максимуму Рассудка. Бьётся для того, кто помнит дорогу.',
    curse: null,
  },
};

/** Цвета клинков особых и крафтовых стволов (модель общая — цвета разные). */
// Экспортируем: World.js красит дропнутое оружие (п.7) в цвет его клинка.
export const WEAPON_TINTS = {
  butter_knife: 0x8a939e,
  mirror_sword: 0xa4b6bf,
  blood_saber: 0xc23a4a,
  chrono_edge: 0xd8a75f,
  crimson_greataxe: 0x8f2b3a,
  weeping_spear: 0x7affe0,
  gear_foil: 0xffd166,
  prism_shard: 0xaef3ff,
  dream_shiv: 0x86ffa4,
  ash_maul: 0xff8a4a,
  cursed_blade: 0x2a1e33,
};

/** Относительная длина модели клинка (вперёд по —Z от рукояти). */
const WEAPON_LENGTHS = {
  butter_knife: 0.52,
  mirror_sword: 1.0,
  blood_saber: 1.05,
  crimson_greataxe: 1.25,
  weeping_spear: 1.45,
  ash_maul: 1.2,
  prism_shard: 1.1,
  chrono_edge: 1.05,
  gear_foil: 1.15,
  dream_shiv: 0.6,
  cursed_blade: 1.15,
};

export class Player {
  constructor(engine, ui, { spawn = new THREE.Vector3(0, 0.58, 11.8), audio = null } = {}) {
    this.engine = engine;
    this.ui = ui;
    // СПРИНТ 4: процедурный звук. Все вызовы через this.audio?.метод() —
    // игра полностью работоспособна и без аудио-движка (тесты, отладка).
    this.audio = audio;
    this._lastStrideSign = 1; // знак синуса шага — для событий «нога коснулась»
    this.spawn = spawn.clone();
    this.maxHealth = 100;
    this.health = this.maxHealth;
    this.meleeDamage = 18;
    this.radius = 0.46;

    // --- МЕХАНИКА БЕЗУМИЯ И РАЗМЕРА ---
    this.maxSanity = 100;
    this.sanity = this.maxSanity;      // читается из main.js: engine.setSanityEffect(player.sanity)
    this.scaleFactor = 1;              // 1 = норма, 0.3 = насекомое, 2.5 = гигант
    this.nearbyMushroom = null;        // ставится из main.js каждый кадр (glow-точка или null)
    this.onMushroomConsumed = null;    // callback: main.js удаляет точку из пула ChunkManager'а

    // --- ИНВЕНТАРЬ И ЭКИПИРОВКА ---
    // inventory хранит только id из ITEMS; стартовый набор — то, в чём герой очнулся.
    // НАКАТ «ДВА ОРУЖИЯ» (п.7): в начале пути лишь верный перочинный нож —
    // дешёвый в бою и вечный в кармане. Особое оружие ждёт в схронах мира.
    this.inventory = ['butter_knife', 'prisoner_rags'];
    this.equippedWeapon = 'butter_knife';
    this.equippedArmor = 'prisoner_rags';
    this.nearbyPickup = null;          // ставится из main.js каждый кадр (лут в мире или null)
    this.onPickupCollected = null;     // callback: main.js кладёт в инвентарь и убирает из мира
    this.nearbyMirror = null;          // ставится из main.js: glow-точка kind:'mirror' или null
    this.onMirrorUsed = null;          // callback: main.js проводит кровавую телепортацию
    this.nearbyChest = null;           // ставится из main.js: сундук-клетка или null
    this.onChestOpened = null;         // callback: main.js платит кровью и выдаёт лут
    this._weaponModels = {};           // кэш собранных моделей оружия: строим один раз, дальше переключаем

    // --- RPG-РАСШИРЕНИЕ: статы, выборы осколков, новые активки ---
    this.gameState = null;             // ставится setGameState() из main.js
    this.mods = null;                  // кэш computeModifiers(gs, inventory)
    this.stealthTimer = 0;             // активная невидимость, сек (читают враги)
    this.stealthCooldown = 0;
    this.summonCooldown = 0;
    this._mindShieldCooldown = 0;      // Щит Разума готов, когда 0
    this.abyssLimit = -10;             // Dungeon.js опускает «пол бездны» в чертогах
    this.perceptionFactor = 1;         // main.js: погода/ночь/броня (читают враги)
    this.moveBodyPenalty = 1;          // штраф голода к скорости (main пересчитывает)
    this.regenBodyPenalty = 1;         // штраф усталости к регенерации
    this.attackBodyPenalty = 1;        // штраф усталости к кулдаунам атак
    this.itemContext = null;           // { getEnemies() } — для Пепельной склянки
    this.nearbyHarvest = null;         // main.js: узел сбора ресурса или null
    this.nearbyHarvestLabel = '';      // подпись для промпта ([E] собрать ...)
    this.onHarvest = null;
    this.nearbyInteractable = null;    // main.js: станция/алтарь/портал или null
    this.onInteractableUsed = null;
    this.nearbyHaven = null;           // main.js: очаг-перекрёсток или null
    this.onHavenRest = null;
    this.onSummonAlly = null;          // main.js: призыв союзника [G]

    this.isDead = false;
    this.controlsEnabled = true;
    this.isGrounded = false;
    this.wasGrounded = false;
    this.jumpCooldown = 0;
    this.attackTime = 0;
    this.attackCooldown = 0;
    this.attackHitCommitted = false;
    this.spellCooldown = 0;
    // П.6: ПРИЁМ ОРУЖИЯ [C] — свой кулдаун и окна временных даров приёмов.
    this.weaponArtCooldown = 0;
    this._artFocusTimer = 0;     // Призматический осколок: следующий удар ×2, гарант-крит
    this._artLifestealTimer = 0; // Кровавый клинок: жатва 30%
    this._artHasteTimer = 0;     // Часовой клинок: такт ×0.5 кулдауна
    this._artReflectTimer = 0;   // Зеркальный клинок: окно отражения любого удара
    // П.3: планж и разгонный взмах после рывка.
    this._plunging = false;
    this._dashBoostTimer = 0;
    // П.7: пепел точит плоть; очаг дарует 90 с защиты.
    this._ashShieldTimer = 0;
    // П.3: КОТЕЛОК У ОЧАГА — временные баффы трапезы (тикают секундами).
    this._mealFullTimer = 0;  // похлёбка: голод точит вдвое медленнее
    this._mealRegenTimer = 0; // отвар: +0.6 плоти/с
    this.onCauldronOpen = null; // main.js: открыть диалог-рецепты
    // П.6: угощение Споровичка — main ставит близость, дёргаем кормёжку.
    this.nearbyPetFeed = null;
    this.onPetFeed = null;
    // П.10: СОЧНОСТЬ БОЯ — main подписывается на боевые акценты
    // (крит/тяжёлая/парирование/добивание/боль): hit-stop и скриншейк снаружи.
    this.onJuice = null;
    this.target = null;

    // yaw/pitch описывают именно луч через центр экрана. Pitch положительный,
    // когда игрок смотрит вверх. Mouse-up повышает этот угол — привычное управление.
    this.yaw = 0;
    this.cameraYaw = 0;
    this.cameraPitch = 0.035;
    // П.4: вторичка — дыхание камеры и инерционная рука с оружием.
    this._breathT = Math.random() * 10;
    this._breathIdle = 1;
    this._prevCamYaw = 0;
    this._prevCamPitch = 0;
    this._weaponBaseX = 0.49; // совпадает с weaponPivot.position в _buildVisuals
    this._weaponBaseY = 1.38;
    this.walkPhase = 0;
    this.hurtFlash = 0;
    this.projectiles = [];
    this.effects = [];
    this.keys = new Set();
    this.justPressed = new Set();
    this.attackQueued = false;

    // --- СПРИНТ 2: ГЛУБОКАЯ БОЕВАЯ СИСТЕМА ---
    // Выносливость: единая валюта рывка (25), блока (2 за ед. урона) и комбо (15).
    this.maxStamina = 100;
    this.stamina = this.maxStamina;
    this.staminaRegenRate = 25;        // ед./сек; только вне атаки/рывка/блока
    this.staminaExhaustedFlash = 0;    // таймер красного мигания шкалы в UI

    // СПРИНТ (удержание [SHIFT]): 7.5 м/с, пьёт 10 стамины/сек во время бега.
    this._isSprinting = false;

    // РЫВОК (ДВОЙНОЕ нажатие [SHIFT] < 300 мс): 25 стамины.
    // НАКАТ «СТЕКЛЯННЫЙ РАЗГОН» (п.6): по умолчанию это скромный «Перескок» —
    // короткий, с серым шлейфом-размытием. С артефактом «Крылья Отражённого
    // Полёта» — полноценный неоновый разгон: длиннее, быстрее, с призраками.
    this.isDashing = false;
    this.dashTime = 0;
    this.invulnerabilityTimer = 0;     // i-frames: takeDamage игнорирует урон
    this._dashDirX = 0;
    this._dashDirZ = 0;
    this._dashSpeed = 12.5;            // скорость ТЕКУЩЕГО рывка (12.5 перескок / 15.5 разгон)
    this._dashGhostPlain = true;       // серое размытие (true) или неон (false)
    this._lastShiftTap = -10;          // время предыдущего нажатия Shift
    this._ghostTimer = 0;              // спавн фантомов каждые 0.05 с рывка
    // БАТУТЫ (п.6): запросник упругой шляпки под нами (ставит main).
    this.bounceProvider = null;
    // ШАГИ ПО МАТЕРИАЛАМ: запросник поверхности под нами (ставит main).
    this.surfaceProvider = null;
    this._squashTimer = 0;             // «пружинный» скуош героя после отскока

    // ЗАРЯЖАЕМАЯ ТЯЖЁЛАЯ АТАКА (удержание ЛКМ > 0.25 с).
    this.isChargingAttack = false;
    this._lmbHeld = false;
    this._lmbDownTime = 0;
    this._queuedHeavy = false;

    // Единые часы боевой системы (double-tap, удержание ЛКМ). Копятся из
    // delta — не зависят от performance.now() и пауз вкладки.
    this._combatClock = 0;

    // Блок [ПКМ]: _blockHeld — сырое состояние кнопки, isBlocking — эффективное
    // (пересчитывается в prePhysics: жив, управляем, есть стамина, не в атаке).
    this._blockHeld = false;
    this.isBlocking = false;
    this._lastBlockTime = -10;   // момент НАЖАТИЯ ПКМ — окно Perfect Parry 0.25 с

    // Высота точки опоры под ногами (пишется ground-лучом в _updateGroundedState).
    this._groundContactY = 0;
    // ЯКОРЬ СТОЙКИ: в покое тело зажато в точке входа в idle по всем трём осям.
    this._idleAnchored = false;
    this._anchorX = 0;
    this._anchorZ = 0;

    // ИСТОЩЕНИЕ (Этап 1): стамина упала до 0 => isExhausted, и флаг держится,
    // пока стамина не отрастёт до 30%. Гистерезис исключает дребезг на границе:
    // нельзя «доить» рывки, танцуя вокруг нуля.
    this.isExhausted = false;

    // УМНОЕ КОМБО: серия продвигается ТОЛЬКО попаданием (whiff сбрасывает).
    // _comboNext — какой шаг исполнит СЛЕДУЮЩИЙ взмах; comboStep — шаг текущего.
    this.comboStep = 1;
    this._comboNext = 1;
    this.comboResetTimer = 0;
    this.attackDuration = 0.45;        // длительность ТЕКУЩЕГО взмаха
    this.attackKind = 'combo';         // 'combo' | 'heavy'
    this._poseKey = 'step1';           // ключ поз анимации текущего взмаха
    this.isFinisherAttack = false;
    this._exhaustedSwing = false;      // взмах в истощении: слабее и медленнее

    this.hasRequestedPointerLock = false;
    // Настройка из меню (0.4..2.0) + накопители для мини-обучения.
    this.mouseSensitivity = 1;
    this.tutorialStats = { look: 0, sprint: 0, jumped: false, block: false, spell: false };
    // Катсцены меню/пролога рулят камерой сами.
    this.cinematic = false;
    this.inputCaptured = false;
    this.pointerLockWarningShown = false;
    this.jumpWhisperCooldown = 0;

    this.aimDirection = new THREE.Vector3(0, 0, -1);
    this.aimPoint = new THREE.Vector3(0, 1, -30);
    this.attackDirection = new THREE.Vector3(0, 0, -1);
    this._cameraPivot = new THREE.Vector3();
    this._cameraAnchor = new THREE.Vector3();
    this._cameraGoal = new THREE.Vector3();
    this._cameraLookTarget = new THREE.Vector3();
    this._cameraRayDirection = new THREE.Vector3();
    this._cameraForward = new THREE.Vector3();
    this._rayEnd = new THREE.Vector3();
    this._horizontalAim = new THREE.Vector3();
    this._tmpVector = new THREE.Vector3();
    this._visualMaterials = [];

    this.body = new CANNON.Body({
      mass: 72,
      material: engine.physicsMaterials.player,
      position: new CANNON.Vec3(spawn.x, spawn.y, spawn.z),
      linearDamping: 0.28,
      angularDamping: 1,
      fixedRotation: true,
      collisionFilterGroup: CollisionGroups.PLAYER,
      collisionFilterMask: CollisionGroups.WORLD | CollisionGroups.ENEMY,
      allowSleep: false,
    });
    this.body.addShape(new CANNON.Sphere(this.radius));
    this.body.updateMassProperties();
    this.engine.physicsWorld.addBody(this.body);

    this.root = this._createPlayerVisual();
    this.root.name = 'Игрок — Осколок';
    this.engine.scene.add(this.root);
    this._syncVisualFromBody();
    this._bindInput();
    this.ui.setFocusGate(true);
    this.ui.showToast('Нажми центральную кнопку, затем используй WASD.', 'arcane');
  }

  /** Called before Engine.step(). Only this method changes movement velocity. */
  prePhysics(delta, enemies, dialogueNpcs) {
    this._refreshAimDirection();

    if (this.isDead) {
      if (this._consumePressed('KeyR')) this.respawn();
      return;
    }

    this.jumpCooldown = Math.max(0, this.jumpCooldown - delta);
    this.jumpWhisperCooldown = Math.max(0, this.jumpWhisperCooldown - delta);
    this.attackCooldown = Math.max(0, this.attackCooldown - delta);
    this.spellCooldown = Math.max(0, this.spellCooldown - delta);
    this.weaponArtCooldown = Math.max(0, this.weaponArtCooldown - delta);
    // П.6: окна даров приёмов тикают по боевым секундам.
    this._artFocusTimer = Math.max(0, this._artFocusTimer - delta);
    this._artLifestealTimer = Math.max(0, this._artLifestealTimer - delta);
    this._artHasteTimer = Math.max(0, this._artHasteTimer - delta);
    this._artReflectTimer = Math.max(0, this._artReflectTimer - delta);
    this._dashBoostTimer = Math.max(0, this._dashBoostTimer - delta);
    this._ashShieldTimer = Math.max(0, this._ashShieldTimer - delta);
    // П.3: трапеза у котелка выдыхается по боевым секундам.
    this._mealFullTimer = Math.max(0, this._mealFullTimer - delta);
    this._mealRegenTimer = Math.max(0, this._mealRegenTimer - delta);
    this._updateGroundedState(delta);

    // --- БОЕВЫЕ ТАЙМЕРЫ (тикают даже без управления — диалог не должен
    // замораживать i-frames и окно комбо в эксплойт) ---
    this._combatClock += delta;
    this.invulnerabilityTimer = Math.max(0, this.invulnerabilityTimer - delta);
    this.staminaExhaustedFlash = Math.max(0, this.staminaExhaustedFlash - delta);

    // ИСТОЩЕНИЕ: вход на нуле, выход только на 30% (гистерезис).
    if (this.stamina <= 0) this.isExhausted = true;
    else if (this.isExhausted && this.stamina >= this.maxStamina * 0.3) this.isExhausted = false;
    // Пока истощены — шкала постоянно горит красным (UI уже умеет).
    if (this.isExhausted) this.staminaExhaustedFlash = Math.max(this.staminaExhaustedFlash, 0.1);
    // RPG: таймеры новых активок и пассивок.
    this.stealthTimer = Math.max(0, this.stealthTimer - delta);
    this.stealthCooldown = Math.max(0, this.stealthCooldown - delta);
    this.summonCooldown = Math.max(0, this.summonCooldown - delta);
    this._mindShieldCooldown = Math.max(0, this._mindShieldCooldown - delta);
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= delta;
      // Пауза после попадания длиннее секунды — серия забыта.
      if (this.comboResetTimer <= 0) this._comboNext = 1;
    }

    // ЗАРЯД ТЯЖЁЛОЙ АТАКИ: ЛКМ удерживается дольше 0.25 с => входим в фазу
    // заряда. Регенерация стамины стоит (см. postPhysics), скорость — 30%.
    if (this._lmbHeld && !this.isChargingAttack && !this.isDashing
      && this.attackTime <= 0 && this.attackCooldown <= 0
      && this.controlsEnabled && !this.isDead
      && this._combatClock - this._lmbDownTime > 0.25) {
      this.isChargingAttack = true;
    }

    // Эффективный блок: кнопка зажата + есть чем блокировать + не в замахе
    // и не в заряде (двумя руками сразу и щитом не работают).
    this.isBlocking = this._blockHeld && this.controlsEnabled && !this.isDead
      && this.stamina > 0 && this.attackTime <= 0 && !this.isChargingAttack;

    // РЫВОК: пока активен — полностью владеет горизонтальной скоростью.
    // Трение/steer не вмешиваются, направление заморожено на момент старта.
    if (this.dashTime > 0) {
      this.dashTime -= delta;
      // Рывок мог стартовать из стойки (damping 0.99) — вернуть боевое 0.28,
      // иначе солвер съедал бы ~7% скорости рывка каждый шаг.
      this._idleAnchored = false;
      this.body.linearDamping = 0.28;
      this.body.velocity.x = this._dashDirX * this._dashSpeed;
      this.body.velocity.z = this._dashDirZ * this._dashSpeed;
      // ФИКС «РЫВКА-ТРАМПЛИНА»: солвер, выдавливая сферу из склона, добавляет
      // вертикальную скорость — на горке это запускало игрока в небо. Падать
      // в рывке можно, взлетать — нет.
      this.body.velocity.y = Math.min(this.body.velocity.y, 0);
      // GHOST TRAIL: каждые 0.05 с — слепок позы героя (серый/неон по тиру).
      this._ghostTimer -= delta;
      if (this._ghostTimer <= 0) {
        this._ghostTimer = 0.05;
        this._spawnDashGhost(this._dashGhostPlain);
      }
      if (this.dashTime <= 0) {
        this.isDashing = false;
        // П.3: окно разгонного взмаха после кончика рывка.
        this._dashBoostTimer = 0.45;
      }
    }

    // П.3: ПЛАНЖ — летим камнем, земля подтвердит приём.
    if (this._plunging) {
      this.body.velocity.x = 0;
      this.body.velocity.z = 0;
      if (this.body.velocity.y > -6) this.body.velocity.y = -13;
      if (this.isGrounded) this._landPlunge(enemies);
    }

    if (!this.controlsEnabled) {
      this._steerVelocity(0, 0, delta, 18);
      return;
    }

    if (this._consumePressed('Tab')) this.toggleTarget(enemies);
    if (this._consumePressed('KeyE')) this.tryInteract(dialogueNpcs);
    if (this._consumePressed('KeyF')) this.castShrinkSpell(enemies);
    if (this._consumePressed('KeyX')) this.tryStealth();
    if (this._consumePressed('KeyC')) this.tryWeaponArt(enemies);
    if (this._consumePressed('KeyG')) this.trySummonAlly();
    if (this._consumePressed('KeyT')) this.tryCook(); // п.3: котелок у очага
    if (this.attackQueued) {
      this.attackQueued = false;
      this.startMeleeAttack(enemies, this._queuedHeavy);
      this._queuedHeavy = false;
    }

    // Target lock мягко держит центр экрана на противнике, но сам удар всё равно
    // идёт в направление reticle — игрок может снять lock и свободно прицелиться.
    if (this.target?.isAlive) {
      const dx = this.target.body.position.x - this.body.position.x;
      const dz = this.target.body.position.z - this.body.position.z;
      const horizontalDistance = Math.max(0.001, Math.hypot(dx, dz));
      // ФИКС КАМЕРЫ: вплотную (<= 1.5 м) atan2 по крошечным dx/dz прыгает на
      // десятки градусов за кадр — камера «сходила с ума» в клинче. Внутри
      // мёртвой зоны прицел замирает, игрок доворачивает мышью сам.
      if (horizontalDistance > 1.5) {
        const targetYaw = Math.atan2(-dx, -dz);
        const targetPitch = Math.atan2(
          this.target.hitPosition.y - (this.body.position.y + 1.2),
          horizontalDistance,
        );
        this.cameraYaw = approachAngle(this.cameraYaw, targetYaw, delta * 3.6);
        this.cameraPitch = damp(this.cameraPitch, clamp(targetPitch, -1.2, 1.2), 7, delta);
      }
    }
    this._refreshAimDirection();

    const forwardX = this.aimDirection.x;
    const forwardZ = this.aimDirection.z;
    const horizontalLength = Math.max(0.001, Math.hypot(forwardX, forwardZ));
    const flatForwardX = forwardX / horizontalLength;
    const flatForwardZ = forwardZ / horizontalLength;
    const rightX = -flatForwardZ;
    const rightZ = flatForwardX;

    let moveX = 0;
    let moveZ = 0;
    if (this._isHeld('KeyW', 'ArrowUp')) moveZ += 1;
    if (this._isHeld('KeyS', 'ArrowDown')) moveZ -= 1;
    if (this._isHeld('KeyD', 'ArrowRight')) moveX += 1;
    if (this._isHeld('KeyA', 'ArrowLeft')) moveX -= 1;

    const hasMovement = moveX !== 0 || moveZ !== 0;
    let desiredX = 0;
    let desiredZ = 0;
    if (hasMovement) {
      const length = Math.hypot(moveX, moveZ);
      moveX /= length;
      moveZ /= length;
      // СПРИНТ (удержание [SHIFT]): 7.5 м/с, пока есть выносливость.
      // Недоступен в блоке и заряде — там свои штрафы скорости.
      this._isSprinting = false;
      const wantsSprint = this._isHeld('ShiftLeft', 'ShiftRight')
        && !this.isBlocking && !this.isChargingAttack && this.stamina > 0;
      // ФИКС СКЕЙЛИНГА: скорость масштабируется телом. Гигант (2.5) шагает
      // размашисто, насекомое (0.3) семенит — иначе смена размера читалась
      // только глазами, а не ногами.
      let speedBase = 5.0 * this.scaleFactor;
      if (wantsSprint) {
        speedBase = 7.5 * this.scaleFactor;
        this._isSprinting = true;
        this.tutorialStats.sprint += delta;
        // Плавный расход: 10/сек, только пока реально движемся.
        this.stamina = Math.max(0, this.stamina - 10 * delta);
      }
      const attackPenalty = this.attackTime > 0 ? 0.58 : 1;
      const blockPenalty = this.isBlocking ? 0.5 : 1;
      const chargePenalty = this.isChargingAttack ? 0.3 : 1; // заряд — почти стойка
      // RPG: моды ловкости и штраф голода (main ставит moveBodyPenalty).
      const speed = speedBase * attackPenalty * blockPenalty * chargePenalty
        * (this.mods?.moveSpeedMult ?? 1) * this.moveBodyPenalty;
      desiredX = (rightX * moveX + flatForwardX * moveZ) * speed;
      desiredZ = (rightZ * moveX + flatForwardZ * moveZ) * speed;
      this.body.wakeUp();
    }

    // РЫВОК: ДВОЙНОЕ нажатие [SHIFT] с интервалом < 300 мс. Одиночное нажатие
    // лишь запоминает время (и начинает спринт удержанием) — конфликтов нет.
    if (this._consumePressed('ShiftLeft') || this._consumePressed('ShiftRight')) {
      const sinceLastTap = this._combatClock - this._lastShiftTap;
      this._lastShiftTap = this._combatClock;
      if (sinceLastTap < 0.3 && !this.isDashing && hasMovement) {
        // RPG: стоимость/i-frames/длительность рывка пересчитаны модификаторами.
        const dashCost = this.mods?.dashCost ?? 25;
        if (this.stamina >= dashCost && !this.isExhausted) {
          this.stamina -= dashCost;
          this._lastShiftTap = -10;         // тройной тап не даёт второй рывок
          // Направление — нормализованный вектор ЖЕЛАЕМОГО движения WASD.
          const dashLength = Math.max(0.001, Math.hypot(desiredX, desiredZ));
          this._dashDirX = desiredX / dashLength;
          this._dashDirZ = desiredZ / dashLength;
          // НАКАТ «СТЕКЛЯННЫЙ РАЗГОН»: без артефакта — скромный Перескок
          // (короче, медленнее, серое размытие); с Крыльями — старый неон.
          const fancy = this.inventory.includes('mirror_wings');
          if (this.mods?.hasBlink) {
            // СДВИГ (Маг III): рывок заменяется коротким телепортом на 7 м.
            this.invulnerabilityTimer = this.mods?.dashIframes ?? 0.25;
            this._performBlink(this._dashDirX, this._dashDirZ);
          } else {
            this.isDashing = true;
            this.dashTime = fancy ? (this.mods?.dashDuration ?? 0.25) : 0.16;
            this.invulnerabilityTimer = fancy ? (this.mods?.dashIframes ?? 0.25) : 0.14;
            this._dashSpeed = fancy ? 15.5 : 12.5;
            this._dashGhostPlain = !fancy;
            // Импульс и первый фантом — В ЭТОТ ЖЕ КАДР: блок переопределения
            // скорости в prePhysics уже отработал выше, и без этих строк рывок
            // стартовал бы с задержкой в кадр — «резким» он быть перестаёт.
            this.body.velocity.x = this._dashDirX * this._dashSpeed;
            this.body.velocity.z = this._dashDirZ * this._dashSpeed;
          }
          this._spawnDashGhost(this._dashGhostPlain);
          this._ghostTimer = 0.05;
          this.audio?.playDash(fancy ? 1 : 0.72); // перескок глуше и короче
        } else {
          this.staminaExhaustedFlash = 0.35; // красное мигание шкалы
        }
      }
    }
    // Пока летим в рывке, steer не трогает скорость (рывок игнорирует трение).
    if (!this.isDashing) {
      if (hasMovement) {
        // Есть намерение идти — штатное демпфирование и плавный разгон.
        this._idleAnchored = false; // якорь стойки снят
        this.body.linearDamping = 0.28;
        this._steerVelocity(desiredX, desiredZ, delta, 24);
      } else if (this.isGrounded) {
        // АНТИ-СКОЛЬЖЕНИЕ v4. Тормоз: демпфирование 0.99 + обнуление X/Z.
        //
        // ФИКС «ПРЫГУНА НА МЕСТЕ»: на склоне нормаль контакта наклонена, и
        // солвер каждый шаг выталкивает сферу ВДОЛЬ неё. Горизонтальную часть
        // толчка мы гасим ниже — а вертикальная накапливалась кадр за кадром:
        // тело подбрасывало (замер: до 58 см и vy до 3.8 м/с на склоне 0.36),
        // raycast терял землю, damping падал до 0.28 — и герой скакал вечно.
        // ФИНАЛЬНОЕ РЕШЕНИЕ — «ПИН К ОПОРЕ». Замер показал: выстрел (до 60 см,
        // vy 4.7) рождается ВНУТРИ шага из позиционной коррекции — стоячая
        // сфера проседает в наклонную грань, Баумгарте бьёт по накопленной
        // пенетрации, и никакая работа со скоростями это не лечит. Поэтому
        // пенетрации просто не даём случиться: каждый кадр стойки ставим тело
        // ровно на точку ground-луча с зазором 5 мм. Контакта нет — коррекции
        // нечего исправлять — стрелять нечем. Пин срабатывает только около
        // опоры (|разница| < 8 см): приземление остаётся естественным.
        this.body.linearDamping = 0.99;
        this.body.velocity.set(0, 0, 0);
        // ЯКОРЬ X/Z: даже с пином по Y тело за сотни кадров «стекало» по
        // склону миллиметровыми толчками солвера (замер: 66 см за 12 с).
        // Фиксируем горизонталь в точке входа в стойку — стоим как статуя.
        //
        // БАГ-ФИКС №33: ЯКОРЬ ПРОТИВ ТЕЛЕПОРТОВ. Раньше якорь отпускало только
        // движение героя: нажал E у портала подземелья из стойки (якорь защёл-
        // кнут на входе), enter() перенёс тело за 20 км — а через кадр ветка
        // стойки возвращала x/z обратно к якорю, СОХРАНЯЯ новый y (-240):
        // герой оказывался на координатах входа, но глубоко под ландшафтом —
        // «падаю под текстуры при входе/выходе» это был он. Теперь расхождение
        // больше 1.5 м возможно ТОЛЬКО от телепорта (анти-скольжение держит
        // миллиметры), и якорь перезащёлкивается на новом месте. Лечит любые
        // переносы разом: данжи, очаг-телепорт, респавн, возвраты квестов.
        if (!this._idleAnchored
          || Math.abs(this.body.position.x - this._anchorX) > 1.5
          || Math.abs(this.body.position.z - this._anchorZ) > 1.5) {
          this._idleAnchored = true;
          this._anchorX = this.body.position.x;
          this._anchorZ = this.body.position.z;
        }
        this.body.position.x = this._anchorX;
        this.body.position.z = this._anchorZ;
        const restY = this._groundContactY + this.radius * this.scaleFactor + 0.005;
        if (Math.abs(this.body.position.y - restY) < 0.08) {
          this.body.position.y = restY;
        }
      } else {
        // В воздухе инерция священна: возвращаем штатное демпфирование и
        // гасим слабо (5), иначе прыжки станут «кирпичными» и паркур умрёт.
        this._idleAnchored = false;
        this.body.linearDamping = 0.28;
        this._steerVelocity(0, 0, delta, 5);
      }
    }

    if (hasMovement || this.attackTime > 0 || this.target?.isAlive) {
      this.yaw = approachAngle(this.yaw, this.cameraYaw, delta * 11);
    }

    if (this._consumePressed('Space') && this.isGrounded && this.jumpCooldown <= 0) {
      // У прыжка нет накопления силы: Cannon получает одну тяжёлую вертикальную
      // скорость, поэтому герой не может подпрыгивать бесконечно по краю плитки.
      // ФИКС СКЕЙЛИНГА v2: sqrt вместо линейного множителя. Высота прыжка
      // в физике = v^2 / 2g, поэтому линейный множитель скорости давал
      // КВАДРАТИЧНУЮ высоту (гигант улетал x6.25, насекомое прыгало x0.09 —
      // на 2 см). Со sqrt высота масштабируется ЛИНЕЙНО с размером тела:
      // гигант x2.5 выше, насекомое x0.3 — оба могут играть в платформер.
      // Прыжок из стойки: снять тормозное демпфирование 0.99 и якорь, иначе
      // они съедят вертикальный импульс в первом же шаге солвера.
      this._idleAnchored = false;
      this.body.linearDamping = 0.28;
      this.body.velocity.y = 7.25 * Math.sqrt(this.scaleFactor);
      this.jumpCooldown = 0.18;
      this.isGrounded = false;
      this.tutorialStats.jumped = true;
      // Реплика должна оставаться редким атмосферным шёпотом, а не звуком
      // интерфейса на каждом прыжке.
      if (this.jumpWhisperCooldown <= 0 && Math.random() < 0.14) {
        this.ui.showToast('Камень на миг забыл про тебя.', 'arcane');
        this.jumpWhisperCooldown = 22;
      }
    }
  }

  /**
   * БАТУТЫ (пожелание п.6, v2): ВСЕ грибы с упругими шляпками — сила
   * подброса строго от размера гриба (Chunk.js: 3.1 + scale·3.0).
   * Шляпка — не тело Cannon: падение на неё ловится здесь, игрок получает
   * чистый подброс, а медленный заход на край превращается в мягкую
   * «резиновую» опору — на шляпке можно стоять и прыгать выше.
   * Цвет спор из данных площадки (фиолет/лайм).
   */
  _updateBouncePads(delta) {
    // Скуош-пружинка визуала: сжатие при подбросе, распрямление по синусу.
    if (this._squashTimer > 0) {
      this._squashTimer = Math.max(0, this._squashTimer - delta);
      const k = Math.sin((this._squashTimer / 0.34) * Math.PI);
      const s = this.scaleFactor;
      this.root.scale.set(s * (1 + 0.16 * k), s * (1 - 0.24 * k), s * (1 + 0.16 * k));
      if (this._squashTimer === 0) this.root.scale.setScalar(s);
    }
    if (!this.bounceProvider || this.isDead || !this.controlsEnabled) return;
    const pad = this.bounceProvider(this.body.position.x, this.body.position.z);
    if (!pad) return;
    const feet = this.body.position.y - this.radius * this.scaleFactor;
    const vy = this.body.velocity.y;
    // 1) Падение на шляпку — упругий подброс. Импульс честного отскока
    //    (-vy*0.55) с полом в pad.power: чем выше прыгнул — тем выше вернулся.
    if (vy < -1.1 && feet <= pad.topY + 0.3 && feet >= pad.topY - 1.0) {
      this._idleAnchored = false;
      this.body.linearDamping = 0.28;
      this.body.velocity.y = Math.max(pad.power, -vy * 0.55 + 5.5);
      this.isGrounded = false;
      this._squashTimer = 0.34;
      this.audio?.playBounce?.(Math.min(1.7, pad.power / 9));
      this._spawnSparkBurst(
        this._tmpVector.set(this.body.position.x, pad.topY + 0.08, this.body.position.z),
        pad.color ?? 0x86c95c, 12, 0.45,
      );
      return;
    }
    // 2) Мягкая опора: медленно наступили на шляпку — она держит вес.
    if (vy <= 0.4 && feet < pad.topY + 0.05 && feet > pad.topY - 0.65) {
      this.body.position.y = pad.topY + this.radius * this.scaleFactor;
      if (this.body.velocity.y < 0) this.body.velocity.y = 0;
      this.isGrounded = true;
      this._groundContactY = pad.topY;
    }
  }

  /** Called after Engine.step(), when Cannon has already solved contacts. */
  postPhysics(delta, enemies, dialogueNpcs) {
    if (!this.isDead && this.body.position.y < (this.abyssLimit ?? -10)) {
      // Хранители Времени при репутации 90 смягчают падение вдвое.
      const abyssMercy = (this.gameState?.reputation?.timekeepers ?? 0) >= 90 ? 17 : 34;
      this.takeDamage(abyssMercy, 'бездна под доской');
      if (!this.isDead) this.respawn();
    }

    // РЕГЕНЕРАЦИЯ СТАМИНЫ — в postPhysics: все боевые флаги кадра
    // (_isSprinting, isChargingAttack, isBlocking, isDashing) уже актуальны.
    // «Покой» = не атакуем, не бежим, не в рывке, не в блоке, не заряжаемся.
    if (!this.isDashing && this.attackTime <= 0 && !this.isBlocking
      && !this.isChargingAttack && !this._isSprinting
      && this.stamina < this.maxStamina) {
      this.stamina = Math.min(this.maxStamina, this.stamina + this.staminaRegenRate * this.regenBodyPenalty * delta);
    }

    // RPG: регенерация плоти (дар «Рост», артефакт «Сердце Топи»).
    if (!this.isDead && this.mods && this.mods.hpRegen > 0 && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + this.mods.hpRegen * delta);
    }
    // П.3: Отвар сердец — котельная регенерация (складывается с дарами).
    if (!this.isDead && this._mealRegenTimer > 0 && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + 0.6 * delta);
    }

    this._syncVisualFromBody();
    this._updateTargetValidity(enemies);
    this._updateMeleeAnimation(delta, enemies);
    this._updateProjectiles(delta, enemies);
    this._updateEffects(delta);
    this._updateBouncePads(delta); // НАКАТ: батутные мега-грибы (п.6)
    this._updateLocomotionAnimation(delta);
    this._updateHurtFlash(delta);
    this._updateCamera(delta);
    this._updateWeaponLag(); // БАГ-ФИКС №30: гвозди для pivot (камера-лаг убран)
    this._updateInteractionPrompt(dialogueNpcs);
  }

  endFrame() {
    this.justPressed.clear();
  }

  setControlsEnabled(enabled) {
    this.controlsEnabled = enabled && !this.isDead;
    if (!enabled) {
      this.keys.clear();
      this.justPressed.clear();
      this.attackQueued = false;
      this._blockHeld = false; // диалог/инвентарь/смерть опускают щит
      this._lmbHeld = false;
      this.isChargingAttack = false;
    }
  }

  /**
   * Explicit focus gate for iframe previews. Canvas receives focus even if the
   * browser refuses pointer lock; that alone is enough for WASD to work.
   */
  captureInput({ requestPointerLock = true } = {}) {
    // Первый пользовательский жест: будим Web Audio (браузерная политика
    // autoplay). Идемпотентно — повторные клики бесплатны.
    this.audio?.unlock();
    const canvas = this.engine.renderer.domElement;
    canvas.focus({ preventScroll: true });
    this.inputCaptured = true;
    this.ui.setFocusGate(false);

    if (requestPointerLock && document.pointerLockElement !== canvas) {
      this.hasRequestedPointerLock = true;
      try {
        const lockRequest = canvas.requestPointerLock?.();
        lockRequest?.catch?.(() => this._notifyPointerLockFallback());
      } catch {
        this._notifyPointerLockFallback();
      }
    }
  }

  /** Возвращает mouse-look сразу после кнопки диалога или клавиши Esc. */
  resumeLookAfterDialogue() {
    if (this.isDead) return;
    this.captureInput({ requestPointerLock: true });
  }

  toggleTarget(enemies) {
    if (this.target?.isAlive) {
      this.target = null;
      this.ui.showToast('Замок цели разомкнут.', 'arcane');
      return;
    }

    const candidates = enemies
      .filter((enemy) => enemy.isAlive && !enemy.isAlly)
      .map((enemy) => ({ enemy, distance: horizontalDistance(this.body.position, enemy.body.position) }))
      .filter((entry) => entry.distance < 24)
      .sort((a, b) => a.distance - b.distance);

    if (candidates.length === 0) {
      this.ui.showToast('Некого запереть взглядом.', 'hurt');
      return;
    }
    this.target = candidates[0].enemy;
    this.ui.showToast(`Взгляд заперт: ${this.target.name}.`, 'arcane');
  }

  clearTarget() {
    this.target = null;
  }

  /**
   * @param {boolean} heavy — заряженная тяжёлая атака (удержание ЛКМ).
   *
   * РЕФАКТОРИНГ КОМБО: шаг взмаха берётся из _comboNext, который продвигается
   * ТОЛЬКО попаданием (см. _updateMeleeAnimation). Махать финишерами по
   * воздуху больше нельзя — воздух не считается за противника.
   */
  startMeleeAttack(enemies, heavy = false) {
    if (this.attackCooldown > 0 || this.isDead || !this.controlsEnabled || this.isDashing) return;

    // П.3: ПЛАНЖ. В воздухе ЛКМ — не взмах, а пике: тело летит вниз,
    // земля отвечает ударной волной (см. _landPlunge).
    if (!this.isGrounded) {
      this._startPlunge();
      return;
    }

    // П.4: УДАР-ПАРИРОВАНИЕ. Лёгкий взмах, пущенный точно во вражеский
    // замах, важнее обычной атаки: клинок встречает клинок — стан врагу.
    if (!heavy && this._tryStrikeParry(enemies)) return;


    // ИСТОЩЕНИЕ: мягкое (< 20% — слабее/медленнее) ИЛИ жёсткое (isExhausted:
    // упали до нуля и ещё не отдышались до 30%). В обоих случаях комбо и криты
    // не работают. Проверяется ДО списания стоимости.
    const exhausted = this.stamina < this.maxStamina * 0.2 || this.isExhausted;

    // НАКАТ «ОСОБОЕ ОРУЖИЕ»: стоимости/темпы читаются из реестра ITEMS —
    // нож сипит по 6, рапира вьётся на треть быстрее, угольный молот хлещет
    // тяжёлой дороже, но сильнее.
    const weaponDef = ITEMS[this.equippedWeapon];
    const heavyCost = (this.mods?.heavyCost ?? 40) + (weaponDef?.heavyCostExtra ?? 0)
      + (this.equippedWeapon === 'crimson_greataxe' ? 10 : 0);
    if (heavy && (this.stamina < heavyCost || this.isExhausted)) {
      this.staminaExhaustedFlash = 0.35;
      heavy = false;
    }
    const staminaCost = heavy ? heavyCost : (weaponDef?.lightCost ?? 15);
    if (this.stamina < staminaCost) {
      this.staminaExhaustedFlash = 0.35;
      return; // нет дыхания даже на лёгкий взмах
    }
    this.stamina -= staminaCost;

    this._exhaustedSwing = exhausted && !heavy;

    // RPG: ловкость/Колесо судьбы/кража времени ускоряют размахи;
    // усталое тело (main ставит attackBodyPenalty) — замедляет.
    // П.6 «Форсированный такт» (приём Часового клинка) форсирует темп вдвое.
    // П.7: гроза тикает в пользу часового клинка (−10% кулдауна).
    const cooldownMult = (this.mods?.attackCooldownMult ?? 1) * this.attackBodyPenalty
      * (weaponDef?.speedMult ?? 1) * (this._artHasteTimer > 0 ? 0.5 : 1)
      * (this.gameState?.weather === 'storm' && this.equippedWeapon === 'chrono_edge' ? 0.9 : 1);
    // Множитель тяжёлой: x2.5 базово, x3 у Багрового палача, ×1.28 молот —
    // считается здесь (на взмахе), а не на попадании: смена оружия посреди
    // замаха больше не переписывает уже начатую атаку.
    this._heavyDamageMult = (this.mods?.heavyDamageMult ?? 2.5)
      * (this.equippedWeapon === 'crimson_greataxe' ? 1.2 : 1)
      * (weaponDef?.heavyMult ?? 1);

    if (heavy) {
      // ТЯЖЁЛАЯ: мощный диагональный размах, большой множитель, огромный отброс.
      this.attackKind = 'heavy';
      this._poseKey = 'heavy';
      this.comboStep = 1;
      this.isFinisherAttack = false;
      this.attackDuration = 0.72;
      this.attackCooldown = 0.9 * cooldownMult;
    } else {
      this.attackKind = 'combo';
      // В истощении серия принудительно сброшена на базовый взмах.
      this.comboStep = this._exhaustedSwing ? 1 : this._comboNext;
      this.isFinisherAttack = this.comboStep === 3;
      this._poseKey = this.comboStep === 3 ? 'step3' : (this.comboStep === 2 ? 'step2' : 'step1');
      const baseDuration = this.isFinisherAttack ? 0.62 : 0.42;
      // Sluggish: истощённый взмах в 1.5 раза дольше.
      this.attackDuration = this._exhaustedSwing ? baseDuration * 1.5 : baseDuration;
      this.attackCooldown = (this.isFinisherAttack ? 0.78 : 0.46) * cooldownMult;
    }

    this._refreshAimDirection();
    this.attackDirection.set(this.aimDirection.x, 0, this.aimDirection.z).normalize();
    this.yaw = Math.atan2(-this.attackDirection.x, -this.attackDirection.z);
    this.attackTime = this.attackDuration;
    this.attackHitCommitted = false;
    this._spawnMeleeArc(this.attackDirection);
    // СПРИНТ 4: свист рассекаемого воздуха. Тяжёлая — ниже и злее,
    // финишер — звонче, истощённый взмах — вялый.
    this.audio?.playSwing(
      this.attackKind === 'heavy' ? 0.62 : (this.isFinisherAttack ? 1.15 : (this._exhaustedSwing ? 0.8 : 1)),
    );

    // ПРОКЛЯТИЕ ФЛАМИНГО: молот голоден. Шанс укуса проверяется НА ВЗМАХЕ,
    // а не на попадании — размахивать голодной птицей опасно даже по воздуху.
    // Порядок важен: сначала укус, потом (в _updateMeleeAnimation) урон врагу —
    // если укус убил героя, взмах уже не завершится.
    if (this.equippedWeapon === 'flamingo_hammer' && Math.random() < 0.2) {
      this.takeDamage(5, 'Голодный фламинго');
    }

    // ИЗМЕНЕНО: Блок автозахвата цели удален. 
    // Теперь камера не будет прилипать к врагу при ударе.
  }

  castShrinkSpell(enemies) {
    if (this.spellCooldown > 0 || this.isDead || !this.controlsEnabled) return;

    // ПРОКЛЯТИЕ РУБАШКИ: рукава стянуты за спиной — жестов для заклинания нет.
    // Проверка стоит ДО кулдауна и создания тел: заблокированный каст не должен
    // ни тратить кулдаун, ни создавать мусор в physicsWorld.
    if (this.equippedArmor === 'straitjacket') {
      this.ui.showToast('Смирительная рубашка сковывает руки. Магия недоступна.', 'hurt');
      return;
    }

    // ГОЛОС БЕЗДНЫ (награда квеста «Грибной шаман»): [F] бьёт волной по всем
    // врагам в радиусе — сгусток мысли усвоил крик грибов.
    if (this.gameState?.questFlags?.voice_of_abyss) {
      this._castAbyssNova(enemies);
      return;
    }

    this._refreshAimDirection();
    const origin = this._getWeaponOrigin();
    const direction = this.aimPoint.clone().sub(origin);
    if (direction.lengthSq() < 0.01) direction.copy(this.aimDirection);
    direction.normalize();

    const spellBody = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.KINEMATIC,
      collisionResponse: false,
      collisionFilterGroup: CollisionGroups.PROJECTILE,
      collisionFilterMask: CollisionGroups.WORLD | CollisionGroups.ENEMY,
    });
    spellBody.addShape(new CANNON.Sphere(0.15));
    spellBody.position.set(origin.x, origin.y, origin.z);
    spellBody.velocity.set(direction.x * 14.6, direction.y * 14.6, direction.z * 14.6);
    this.engine.physicsWorld.addBody(spellBody);

    const orb = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.18, 1),
      new THREE.MeshBasicMaterial({ color: 0xd9ff86 }),
    );
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.25, 0.032, 4, 8),
      new THREE.MeshBasicMaterial({ color: 0xb95af2, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
    );
    halo.rotation.x = Math.PI / 2;
    orb.add(core, halo);
    for (let index = 0; index < 4; index += 1) {
      const shard = new THREE.Mesh(
        new THREE.TetrahedronGeometry(0.052, 0),
        new THREE.MeshBasicMaterial({ color: index % 2 ? 0x8ef0a0 : 0xe98cff }),
      );
      const angle = (index / 4) * Math.PI * 2;
      shard.position.set(Math.cos(angle) * 0.31, Math.sin(angle * 2) * 0.11, Math.sin(angle) * 0.31);
      orb.add(shard);
    }
    const light = new THREE.PointLight(0xb37af0, 3.6, 4.8, 2);
    orb.add(light);
    orb.position.copy(origin);
    this.engine.scene.add(orb);

    this.projectiles.push({
      body: spellBody,
      mesh: orb,
      life: 2.2,
      lastPosition: origin.clone(),
      spin: 7 + Math.random() * 5,
    });
    this.spellCooldown = 1.12 * (this.mods?.spellCooldownMult ?? 1);
    // Направление заклинания считывается по самой траектории и reticle; лишний
    // combat-log здесь только отвлекает от кадра, поэтому реплики нет.
  }

  /** «Голос бездны»: кольцевая волна — сжатие и урон всем врагам в 6.5 м. */
  _castAbyssNova(enemies) {
    const originX = this.body.position.x;
    const originZ = this.body.position.z;
    // Репутация Хранителей 30+: сжатие держится дольше (лучшее замедление).
    const shrinkDur = (this.mods?.shrinkDuration ?? 12)
      + ((this.gameState?.reputation?.timekeepers ?? 0) >= 30 ? 6 : 0);
    const hitDamage = Math.max(1, Math.round(18 * (this.mods?.spellDamageMult ?? 1) * (this.mods?.damageOwnedMult ?? 1)));
    let hits = 0;
    for (const enemy of enemies) {
      if (!enemy.isAlive || enemy.isAlly) continue;
      const dx = enemy.body.position.x - originX;
      const dz = enemy.body.position.z - originZ;
      if (dx * dx + dz * dz > 6.5 * 6.5) continue;
      enemy.applyShrink(shrinkDur);
      enemy.takeDamage(hitDamage, 'голос бездны');
      this._spawnSparkBurst(enemy.hitPosition, 0x8ef0a0, 10, 0.5);
      hits += 1;
    }
    // Волна: двойной сноп искр вокруг героя + VHS-спазм кадра.
    const ring = new THREE.Vector3(originX, this.body.position.y + 0.9, originZ);
    this._spawnSparkBurst(ring, 0x8ef0a0, 22, 0.55);
    this._spawnSparkBurst(ring, 0xb26bff, 18, 0.5);
    this.hurtFlash = Math.max(this.hurtFlash, 0.12);
    this.spellCooldown = 5 * (this.mods?.spellCooldownMult ?? 1);
    this.tutorialStats.spell = true;
    this.audio?.playHit(0.5);
    this.ui.showToast(hits > 0 ? `Бездна выдохнула твоим ртом. Целей: ${hits}.` : 'Бездна выдохнула впустую.', 'arcane');
  }

  tryInteract(dialogueNpcs) {
    const closest = dialogueNpcs
      .map((npc) => ({ npc, distance: horizontalDistance(this.body.position, npc.position) }))
      .filter((entry) => entry.distance <= entry.npc.interactionRadius)
      .sort((a, b) => a.distance - b.distance)[0];

    if (closest) {
      this.ui.openDialogue(closest.npc);
      this.setControlsEnabled(false);
      if (document.pointerLockElement === this.engine.renderer.domElement) document.exitPointerLock();
      return;
    }

    // NPC рядом нет — может, на земле лежит светящийся предмет?
    if (this.nearbyPickup) {
      if (this.onPickupCollected) {
        this.onPickupCollected(this.nearbyPickup);
        this.nearbyPickup = null;
      }
      return;
    }

    // Великое Зеркало ждёт плату? Телепорт важнее еды.
    if (this.nearbyMirror) {
      if (this.onMirrorUsed) this.onMirrorUsed(this.nearbyMirror);
      return;
    }

    // Сундук-клетка просит крови.
    if (this.nearbyChest) {
      if (this.onChestOpened) this.onChestOpened(this.nearbyChest);
      return;
    }

    // Или рядом светится гигантский гриб?
    if (this.nearbyMushroom) {
      this.consumeMushroom();
      return;
    }

    // RPG: узел сбора ресурса (кристаллы/споры/шестерни/пепел).
    if (this.nearbyHarvest) {
      if (this.onHarvest) this.onHarvest(this.nearbyHarvest);
      return;
    }

    // RPG: очаг-перекрёсток (сон до утра).
    if (this.nearbyHaven) {
      if (this.onHavenRest) this.onHavenRest(this.nearbyHaven);
      return;
    }

    // П.6: Споровичок в двух шагах и проголодался — угостить слезой.
    if (this.nearbyPetFeed) {
      if (this.onPetFeed) this.onPetFeed();
      return;
    }

    // RPG: станция крафта / алтарь / портал подземелья.
    if (this.nearbyInteractable) {
      if (this.onInteractableUsed) this.onInteractableUsed(this.nearbyInteractable);
      return;
    }

    this.ui.showToast('Туман не отвечает.', 'hurt');
  }

  /**
   * МЕХАНИКА БЕЗУМИЯ: игрок съедает светящийся мега-гриб.
   * -25 Рассудка и случайный размер: 0.3 (насекомое) или 2.5 (гигант).
   * Удаление glow-точки из пула делает main.js через onMushroomConsumed —
   * Player не знает о существовании ChunkManager'а и не должен.
   */
  consumeMushroom() {
    if (this.isDead || !this.controlsEnabled) return false;

    // RPG: Воля снижает потери рассудка (sanityLossMult).
    this.sanity = Math.max(0, this.sanity - 25 * (this.mods?.sanityLossMult ?? 1));

    const newScale = Math.random() < 0.5 ? 0.3 : 2.5;
    this._applyScale(newScale);

    // Короткий VHS-спазм кадра: реальность сопротивляется пересборке тела.
    this.hurtFlash = Math.max(this.hurtFlash, 0.1);

    if (this.onMushroomConsumed) {
      this.onMushroomConsumed(this.nearbyMushroom);
      this.nearbyMushroom = null;
    }

    const flavor = newScale < 1
      ? `Мир вырастает над тобой. Ты — насекомое. [Рассудок: ${this.sanity}]`
      : `Ты перерастаешь этот мир. [Рассудок: ${this.sanity}]`;
    this.ui.showToast(flavor, this.sanity < 50 ? 'hurt' : 'arcane');
    return true;
  }

  /**
   * Смена физического и визуального размера игрока.
   *
   * ВАЖНО (Cannon-es): scale у шейпов не существует. Единственный корректный
   * путь — снять старую CANNON.Sphere с тела, добавить новую с другим радиусом
   * и пересчитать массу/инерцию через updateMassProperties(). Попытка мутировать
   * shape.radius на живом теле оставляет протухшие boundingRadius/AABB у
   * broadphase и даёт «призрачные» контакты.
   */
  _applyScale(scale) {
    const previousRadius = this.radius * this.scaleFactor;
    this.scaleFactor = scale;
    const newRadius = this.radius * scale;

    // 1) Физика: полная замена шейпа.
    while (this.body.shapes.length > 0) {
      this.body.removeShape(this.body.shapes[0]);
    }
    this.body.addShape(new CANNON.Sphere(newRadius));
    this.body.updateMassProperties();
    this.body.updateBoundingRadius();

    // 2) Если мы ВЫРОСЛИ — приподнимаем центр тела, иначе новая большая сфера
    // окажется наполовину в земле и solver выстрелит игроком вверх.
    if (newRadius > previousRadius) {
      this.body.position.y += (newRadius - previousRadius) + 0.04;
    }
    this.body.velocity.y = Math.min(this.body.velocity.y, 0.5);
    this.body.wakeUp();

    // 3) Визуал: масштабируем весь low-poly риг целиком.
    this.root.scale.setScalar(scale);
  }

  /**
   * НАКАТ «ДВА ОРУЖИЯ» (пожелание п.7): колесо мыши переключает нож ↔ особое.
   * Перочинный нож вечен (не дорожает и не теряется), особое в инвентаре
   * одно: новое находное вытесняет старое под ноги пикапом (main.giveItem).
   */
  cycleWeapon() {
    const special = this.inventory.find((id) => ITEMS[id]?.slot === 'weapon' && id !== 'butter_knife') ?? null;
    if (!special) {
      // ХАБ МИНИМАЛИЗМА: пустой рык издаём ОДИН раз за забег — игрок и так
      // видит по строке «В РУКАХ», что крутить нечего (пожелание: HUD чище).
      if (!this._noSecondWeaponTold) {
        this._noSecondWeaponTold = true;
        this.ui.showToast('Второго оружия нет — схроны у построек куют клинки с характером.', 'hurt');
      }
      return;
    }
    const hasKnife = this.inventory.includes('butter_knife');
    const next = (hasKnife && this.equippedWeapon === 'butter_knife') ? special
      : (hasKnife ? 'butter_knife' : special);
    if (next === this.equippedWeapon) return;
    this.equippedWeapon = next;
    this.updateEquipmentVisuals();
    this.recalculateStats();
    this.audio?.playWeaponSwitch?.();
    const def = ITEMS[next];
    this.ui.showToast(`В руках: ${def.name}${next === 'butter_knife' ? ' — экономит выносливость' : ''}.`, 'arcane');
  }

  /**
   * Экипировка предмета из инвентаря (вызывается UI через main.js).
   * Слот определяется по реестру ITEMS, визуал перестраивается сразу.
   */
  equipItem(itemId) {
    const definition = ITEMS[itemId];
    if (!definition || !this.inventory.includes(itemId) || this.isDead) return false;

    if (definition.slot === 'weapon') {
      if (this.equippedWeapon === itemId) return false;
      this.equippedWeapon = itemId;
    } else if (definition.slot === 'armor') {
      if (this.equippedArmor === itemId) return false;
      this.equippedArmor = itemId;
    } else {
      return false;
    }

    this.updateEquipmentVisuals();
    this.recalculateStats(); // новое оружие — новый базовый урон
    this.ui.showToast(
      definition.curse ? `${definition.name}: ${definition.curse}` : `Экипировано: ${definition.name}.`,
      definition.curse ? 'hurt' : 'arcane',
    );
    return true;
  }

  // ---------------------------------------------------------------------------
  // RPG: СТАТЫ / ПРЕДМЕТЫ / АКТИВКИ
  // ---------------------------------------------------------------------------

  /** Привязка общего состояния игры + первичный пересчёт модификаторов. */
  setGameState(gameState) {
    this.gameState = gameState;
    this.recalculateStats();
  }

  /**
   * Пересчитать производные статы из Skills.computeModifiers + экипировки.
   * Зовётся после ЛЮБОГО изменения: навык, стат, новый артефакт, выбор осколка.
   * Текущие шкалы сохраняются пропорционально (в процентах от максимума).
   */
  recalculateStats() {
    if (!this.gameState) return;
    this.mods = computeModifiers(this.gameState, this.inventory);
    const staminaRatio = this.maxStamina > 0 ? this.stamina / this.maxStamina : 1;
    const sanityRatio = this.maxSanity > 0 ? this.sanity / this.maxSanity : 1;
    this.maxStamina = Math.round(this.mods.maxStamina);
    this.maxSanity = Math.round(this.mods.maxSanity);
    this.stamina = clamp(this.maxStamina * staminaRatio, 0, this.maxStamina);
    this.sanity = clamp(this.maxSanity * sanityRatio, 0, this.maxSanity);
    const weaponDef = ITEMS[this.equippedWeapon];
    this.meleeDamage = Math.max(1, Math.round(
      (weaponDef?.damage ?? 18) * this.mods.meleeDamageMult * this.mods.damageOwnedMult,
    ));
    // П.12: Лапка вечного опоздания ускоряет отдышку.
    this.staminaRegenRate = 25 * (this.mods?.staminaRegenMult ?? 1);
  }

  /**
   * Расходник из инвентаря (кнопка ИСПОЛЬЗОВАТЬ; UI -> main -> сюда).
   * Предмет исчезает из карманов при УСПЕХЕ. Возвращает boolean.
   */
  useItem(itemId) {
    const definition = ITEMS[itemId];
    if (!definition || definition.slot !== 'consumable' || this.isDead) return false;
    const gs = this.gameState;

    if (itemId === 'blood_wine') {
      if (this.health >= this.maxHealth) { this.ui.showToast('Плоть цела — вино подождёт.', 'hurt'); return false; }
      this.health = Math.min(this.maxHealth, this.health + 35);
      this.ui.showToast('Кровавое вино: +35 плоти. Кислое, мстительное.', 'arcane');
    } else if (itemId === 'tear_solution') {
      if (this.sanity >= this.maxSanity) { this.ui.showToast('Рассудок цел — раствор подождёт.', 'hurt'); return false; }
      this.sanity = Math.min(this.maxSanity, this.sanity + 40);
      this.ui.showToast('Раствор слёз: +40 рассудка. Не плачь больше — раствор сделает это за тебя.', 'arcane');
    } else if (itemId === 'dream_bread') {
      if (!gs) return false;
      gs.hunger = Math.max(0, gs.hunger - 50);
      gs.fatigue = Math.max(0, gs.fatigue - 30);
      this.ui.showToast('Хлеб снов: голод −50, усталость −30. Откусывает и твой сон.', 'arcane');
    } else if (itemId === 'ash_flask') {
      const enemies = this.itemContext?.getEnemies?.() ?? [];
      let hits = 0;
      for (const enemy of enemies) {
        if (!enemy.isAlive || enemy.isAlly) continue;
        const dx = enemy.body.position.x - this.body.position.x;
        const dz = enemy.body.position.z - this.body.position.z;
        if (dx * dx + dz * dz > 36) continue; // 6 м
        enemy.takeDamage(40, 'пепельная склянка');
        this._spawnSparkBurst(enemy.hitPosition, 0xcfc4d8, 14, 0.6);
        hits += 1;
      }
      const ring = this._getWeaponOrigin();
      this._spawnSparkBurst(ring, 0x9a93a8, 20, 0.55);
      this.hurtFlash = Math.max(this.hurtFlash, 0.1);
      this.audio?.playHit(0.55);
      this.ui.showToast(hits > 0 ? `Склянка разлетелась пеплом. Целей: ${hits}.` : 'Склянка разлетелась впустую.', 'arcane');
    } else {
      return false;
    }

    const index = this.inventory.indexOf(itemId);
    if (index !== -1) this.inventory.splice(index, 1);
    return true;
  }

  /**
   * П.6: ПРИЁМ ОРУЖИЯ [C]. У каждого особого клинка — свой выпад за
   * 30 выносливости и 6 секунд перезарядки. Приёмы не ломают обычные
   * взмахи: отдельный код-путь, общие только takeDamage/эффекты.
   */
  tryWeaponArt(enemies) {
    if (this.isDead || !this.controlsEnabled) return;
    const id = this.equippedWeapon;
    if (id === 'butter_knife') {
      this.ui.showToast('У перочинного ножа нет приёмов — он и есть приём.', 'hurt');
      return;
    }
    if (this.weaponArtCooldown > 0) {
      this.ui.showToast(`Приём ещё не отдохнул (${Math.ceil(this.weaponArtCooldown)} с).`, 'hurt');
      return;
    }
    const COST = 30;
    if (this.stamina < COST) {
      this.staminaExhaustedFlash = 0.35;
      return;
    }
    const weaponDef = ITEMS[id];
    if (!weaponDef) return;
    this.stamina -= COST;
    // NG+: артефакт «Остановленная Минута» (дар 2-го круга) ускоряет приёмы.
    this.weaponArtCooldown = 6 * (this.mods?.artCooldownMult ?? 1);

    // База урона приёма — честный урон клинка с масштабом тела игрока.
    const base = Math.max(1, Math.round(weaponDef.damage * this.scaleFactor * (this.mods?.damageOwnedMult ?? 1)));
    const origin = this.body.position;

    // Сбор целей конусом: дальность + «перед лицом» (dot прицела).
    const collectCone = (range, dotMin = 0.25) => {
      const out = [];
      for (const enemy of enemies) {
        if (!enemy.isAlive || enemy.isAlly) continue;
        const dx = enemy.body.position.x - origin.x;
        const dz = enemy.body.position.z - origin.z;
        const d = Math.hypot(dx, dz);
        if (d > range) continue;
        const dot = d < 0.5 ? 1 : (dx / d) * this.attackDirection.x + (dz / d) * this.attackDirection.z;
        if (dot >= dotMin) out.push(enemy);
      }
      return out;
    };
    // Сбор целей кругом вокруг героя.
    const collectRing = (range) => {
      const out = [];
      for (const enemy of enemies) {
        if (!enemy.isAlive || enemy.isAlly) continue;
        const dx = enemy.body.position.x - origin.x;
        const dz = enemy.body.position.z - origin.z;
        if (dx * dx + dz * dz <= range * range) out.push(enemy);
      }
      return out;
    };
    const hit = (victim, mult, opts = null) => {
      const result = victim.takeDamage(Math.max(1, Math.round(base * mult)), 'приём оружия', {
        attackerX: origin.x, attackerZ: origin.z, ...opts,
      });
      // П.12: Чёрное Лезвие пьёт плоть и за приёмы.
      if (id === 'cursed_blade' && result.applied > 0) this.health = Math.max(5, this.health - 1);
      if (this._artLifestealTimer > 0 && result.applied > 0) {
        this.health = Math.min(this.maxHealth, this.health + result.applied * 0.3);
      }
      return result;
    };

    switch (id) {
      case 'weeping_spear': {
        // «Протыкание слёз»: шаг-выпад вперёд + удар по конусу.
        this._refreshAimDirection();
        const lx = this.attackDirection.x;
        const lz = this.attackDirection.z;
        this.body.velocity.x = lx * 11;
        this.body.velocity.z = lz * 11;
        let hits = 0;
        for (const t of collectCone(4.6, 0.3)) { hit(t, 1.6); this._spawnSparkBurst(t.hitPosition, 0x7affe0, 12, 0.5); hits += 1; }
        this.audio?.playSwing(1.25);
        this.ui.showToast(`Приём «Протыкание слёз»${hits ? `: целей — ${hits}.` : ' ушёл в пустоту.'}`, 'arcane');
        break;
      }
      case 'crimson_greataxe': {
        // «Круговая жатва»: полный оборот, весь круг 2.8 м.
        let hits = 0;
        for (const t of collectRing(2.8)) { hit(t, 1.4, { isHeavy: true }); this._spawnSparkBurst(t.hitPosition, 0x8f2b3a, 14, 0.55); hits += 1; }
        this.audio?.playSwing(0.6);
        this.audio?.playHit(0.8);
        this.ui.showToast(`Приём «Круговая жатва»${hits ? `: ${hits} голов катится.` : ' взрезал воздух.'}`, 'arcane');
        break;
      }
      case 'dream_shiv': {
        // «Тройной сонный бросок»: веер трёх рыдалей (система снарядов как у [F]).
        this._refreshAimDirection();
        for (const spread of [-0.18, 0, 0.18]) {
          const c = Math.cos(spread);
          const s = Math.sin(spread);
          const dx = this.attackDirection.x * c - this.attackDirection.z * s;
          const dz = this.attackDirection.x * s + this.attackDirection.z * c;
          const body = new CANNON.Body({
            mass: 0, type: CANNON.Body.KINEMATIC, collisionResponse: false,
            collisionFilterGroup: CollisionGroups.PROJECTILE,
            collisionFilterMask: CollisionGroups.WORLD | CollisionGroups.ENEMY,
          });
          body.addShape(new CANNON.Sphere(0.12));
          const oy = origin.y + 1.1;
          body.position.set(origin.x, oy, origin.z);
          body.velocity.set(dx * 17, 0.4, dz * 17);
          this.engine.physicsWorld.addBody(body);
          const mesh = new THREE.Mesh(
            new THREE.TetrahedronGeometry(0.16, 0),
            new THREE.MeshBasicMaterial({ color: 0x86ffa4 }),
          );
          this.engine.scene.add(mesh);
          this.projectiles.push({
            body, mesh, life: 1.6, lastPosition: new THREE.Vector3(origin.x, oy, origin.z),
            spin: 12, kind: 'shiv', damage: Math.max(1, Math.round(base * 1.5)),
          });
        }
        this.audio?.playSwing(1.4);
        this.ui.showToast('Приём «Тройной сонный бросок»: рыдали полетели гулять.', 'arcane');
        break;
      }
      case 'gear_foil': {
        // «Веер фат»: три мгновенных взмаха по конусу — шестерёнки не спят.
        let hits = 0;
        const targets = collectCone(4.0, 0.35);
        for (let round = 0; round < 3; round += 1) {
          for (const t of targets) {
            if (!t.isAlive) continue;
            hit(t, 0.55);
            hits += 1;
          }
        }
        for (const t of targets) this._spawnSparkBurst(t.hitPosition, 0xffd166, 10, 0.45);
        this.attackCooldown = 0; // завод спустил пружину кулдауна
        this.audio?.playSwing(1.55);
        this.ui.showToast(`Приём «Веер фат»${hits ? `: ${hits} укола.` : ' вспорол тишину.'}`, 'arcane');
        break;
      }
      case 'prism_shard': {
        // «Фокус причины»: следующий удар — ×2 с гарантированным критом.
        this._artFocusTimer = 2.5;
        this._spawnSparkBurst(this._getWeaponOrigin(), 0xaef3ff, 16, 0.5);
        this.audio?.playChime(1.5);
        this.ui.showToast('Приём «Фокус причины»: грань нашла, куда бить. Следующий удар — ×2 с критом.', 'arcane');
        break;
      }
      case 'ash_maul': {
        // «Удар глыбы»: взрыв кругом 3.2 м, как рухнула башня.
        let hits = 0;
        for (const t of collectRing(3.2)) { hit(t, 1.2, { isHeavy: true, ignoresBlock: true }); this._spawnSparkBurst(t.hitPosition, 0xff8a4a, 16, 0.6); hits += 1; }
        this.audio?.playThunder();
        this.hurtFlash = Math.max(this.hurtFlash, 0.1);
        this.ui.showToast(`Приём «Удар глыбы»${hits ? `: ${hits} цели под обломками.` : ' вспахал землю.'}`, 'arcane');
        break;
      }
      case 'blood_saber': {
        // «Красная жатва»: 4 с жатвы — 30% урона возвращается плотью.
        this._artLifestealTimer = 4;
        this._spawnSparkBurst(this._getWeaponOrigin(), 0xc23a4a, 16, 0.5);
        this.audio?.playChime(0.8);
        this.ui.showToast('Приём «Красная жатва»: клинок пьёт вдвое жаднее. 4 секунды.', 'arcane');
        break;
      }
      case 'chrono_edge': {
        // «Форсированный такт»: кулдауны взмахов удвоены в темпе (×0.5 на 3 с).
        this._artHasteTimer = 3;
        this.attackCooldown = 0;
        this.audio?.playChime(1.9);
        this.ui.showToast('Приём «Форсированный такт»: часы бегут вдвое быстрее. 3 секунды.', 'arcane');
        break;
      }
      case 'mirror_sword': {
        // «Отражение»: окно 0.7 с — любой удар возвращается зеркальной яростью.
        this._artReflectTimer = 0.7;
        this._spawnSparkBurst(this._getWeaponOrigin(), 0xa4b6bf, 18, 0.5);
        this.audio?.playBlink();
        this.ui.showToast('Приём «Отражение»: клинок стал зеркалом. 0.7 секунды!', 'arcane');
        break;
      }
      case 'cursed_blade': {
        // П.12 «Кровавый обет»: конус ×1.8, плата — 3 плоти сверх обычной жатвы.
        this.health = Math.max(5, this.health - 3);
        let hits = 0;
        for (const t of collectCone(4.2, 0.3)) { hit(t, 1.8); this._spawnSparkBurst(t.hitPosition, 0x2a1e33, 16, 0.6); hits += 1; }
        this.audio?.playHit(0.5);
        this.ui.showToast(`Приём «Кровавый обет»${hits ? `: честь отдана ${hits} врагам.` : ' обагрил лишь воздух.'}`, 'hurt');
        break;
      }
      case 'flamingo_hammer': {
        // «Крокетная подача»: фламинго играет головой соперника как мячом.
        let hits = 0;
        for (const t of collectCone(4.4, 0.35)) { hit(t, 1.3, { isFinisher: true }); this._spawnSparkBurst(t.hitPosition, 0xff9ec4, 16, 0.6); hits += 1; }
        this.audio?.playSwing(0.7);
        this.ui.showToast(`Приём «Крокетная подача»${hits ? `: мяч полетел в ${hits} ворот.` : ' — аут.'}`, 'arcane');
        break;
      }
      default:
        this.ui.showToast('Этот клинок молчит: приёма у него нет.', 'hurt');
        break;
    }
  }

  /**
   * П.3: ПЛАНЖ — старт пике в воздухе (вызывается из startMeleeAttack).
   * Стоимость как у лёгкого взмаха; тело бросается вниз, ударная волна —
   * в _landPlunge при касании земли.
   */
  _startPlunge() {
    const weaponDef = ITEMS[this.equippedWeapon];
    const cost = weaponDef?.lightCost ?? 15;
    if (this.stamina < cost || this._plunging) return;
    this.stamina -= cost;
    this._plunging = true;
    this.attackCooldown = 0.5;
    this.body.velocity.x = 0;
    this.body.velocity.z = 0;
    this.body.velocity.y = Math.min(this.body.velocity.y, -10);
    this.audio?.playSwing(0.7);
  }

  /**
   * П.4: ВСТРЕЧНЫЙ УДАР. Ищет врага в активном замахе (окно — середина
   * жеста, до момента нанесения урона); ближайшего, перед лицом игрока.
   * Успех: враг оглушён (NPC.applyStrikeParry), игрок получает глоток
   * выносливости и короткую паузу (стан нельзя «дюпать» беспрерывно).
   */
  _tryStrikeParry(enemies) {
    this._refreshAimDirection();
    const reach = 3.0 * this.scaleFactor;
    let best = null;
    let bestDsq = reach * reach;
    for (const enemy of enemies) {
      if (!enemy.isAlive || enemy.isAlly || !(enemy.attackTimeline > 0) || enemy.attackLanded) continue;
      const progress = 1 - enemy.attackTimeline / 0.52;
      if (progress < 0.1 || progress > 0.47) continue; // только середина замаха
      const dx = enemy.body.position.x - this.body.position.x;
      const dz = enemy.body.position.z - this.body.position.z;
      const dsq = dx * dx + dz * dz;
      if (dsq >= bestDsq) continue;
      const dot = (dx * this.aimDirection.x + dz * this.aimDirection.z) / Math.max(0.001, Math.sqrt(dsq));
      if (dot < 0.3) continue; // только тот, на кого смотрим
      best = enemy;
      bestDsq = dsq;
    }
    if (!best) return false;
    best.applyStrikeParry?.();
    this.attackCooldown = 0.34;
    this.stamina = Math.min(this.maxStamina, this.stamina + 8); // награда за смелость
    this._spawnSparkBurst(this._getWeaponOrigin(), 0xbdf6ff, 18, 0.5);
    this.audio?.playParry?.();
    this.onJuice?.('parry', this._getWeaponOrigin()); // п.10: hit-stop + встряска; п.3: GPU-искры
    this.ui.showToast('ВСТРЕЧНЫЙ УДАР! Враг оглушён — добивания по нему ×2.', 'arcane');
    return true;
  }

  /** П.3: земля приняла планж — волна по кругу 2.7 м. */
  _landPlunge(enemies) {
    this._plunging = false;
    const weaponDef = ITEMS[this.equippedWeapon];
    const base = Math.max(1, Math.round((weaponDef?.damage ?? 18) * this.scaleFactor * 1.4 * (this.mods?.damageOwnedMult ?? 1)));
    const originX = this.body.position.x;
    const originZ = this.body.position.z;
    let hits = 0;
    for (const enemy of enemies) {
      if (!enemy.isAlive || enemy.isAlly) continue;
      const dx = enemy.body.position.x - originX;
      const dz = enemy.body.position.z - originZ;
      if (dx * dx + dz * dz > 2.7 * 2.7) continue;
      enemy.takeDamage(base, 'ударная волна планжа', { isHeavy: true, attackerX: originX, attackerZ: originZ });
      this._spawnSparkBurst(enemy.hitPosition, 0xffd9a0, 12, 0.5);
      hits += 1;
    }
    const ring = new THREE.Vector3(originX, this.body.position.y + 0.2, originZ);
    this._spawnSparkBurst(ring, 0xc9b8ff, 18, 0.45);
    this.audio?.playHit(0.6);
    this.hurtFlash = Math.max(this.hurtFlash, 0.06);
    if (hits > 0) {
      this.onJuice?.('plunge', ring); // п.10: земля дрогнула; п.3: пыль волной
      this.ui.showToast(`Планж! Земля ответила по ${hits} цели.`, 'arcane');
    }
  }

  /** Тень (Ловкач III) [X]: 3 секунды невидимости для врагов. */
  tryStealth() {
    if (!this.mods?.hasStealth || this.isDead || !this.controlsEnabled) return;
    if (this.stealthTimer > 0 || this.stealthCooldown > 0) {
      this.ui.showToast(`Тень ещё не собралась (${Math.ceil(Math.max(this.stealthTimer, this.stealthCooldown))} с).`, 'hurt');
      return;
    }
    // П.7: туман держит Тень почти вдвое дольше — мгла любит прятки.
    this.stealthTimer = this.gameState?.weather === 'fog' ? 4.5 : 3;
    this.stealthCooldown = 40;
    this._spawnDashGhost();
    this._spawnDashGhost();
    this.audio?.playBlink();
    this.ui.showToast('Ты складываешься в тень. 3 секунды тишины.', 'arcane');
  }

  /** П.3: КОТЕЛОК У ОЧАГА [T] — рецепты открывает main (диалог-псевдоNPC). */
  tryCook() {
    if (this.isDead || !this.controlsEnabled) return;
    if (!this.nearbyHaven) {
      this.ui.showToast('Котелок висит только над живым огнём. Найди очаг-перекрёсток.', 'hurt');
      return;
    }
    this.onCauldronOpen?.();
  }

  /** Призыв союзника-осколка [G] — репутация Осколков 60+. Тело создаёт main. */
  trySummonAlly() {
    if (!this.gameState || this.isDead || !this.controlsEnabled) return;
    if ((this.gameState.reputation?.shards ?? 0) < 60) {
      this.ui.showToast('Осколки не отзываются: нужна репутация 60 у фракции Осколков.', 'hurt');
      return;
    }
    if (this.summonCooldown > 0) {
      this.ui.showToast(`Призыв перезаряжается (${Math.ceil(this.summonCooldown)} с).`, 'hurt');
      return;
    }
    if (!this.onSummonAlly?.()) return;
    this.summonCooldown = 90;
  }

  /** СДВИГ (Маг III): телепорт рывка на 7 м с контролем стен и пола. */
  _performBlink(dirX, dirZ) {
    const from = { x: this.body.position.x, y: this.body.position.y + 0.1, z: this.body.position.z };
    const to = { x: from.x + dirX * 7, y: from.y, z: from.z + dirZ * 7 };
    const wall = this.engine.raycastWorld(from, to);
    let travel = 7;
    if (wall) {
      const hx = wall.hitPointWorld.x - from.x;
      const hz = wall.hitPointWorld.z - from.z;
      travel = Math.max(0.4, Math.hypot(hx, hz) - 0.7);
    }
    this._idleAnchored = false;
    this.body.linearDamping = 0.28;
    this.body.position.x += dirX * travel;
    this.body.position.z += dirZ * travel;
    // Мягкое приземление: ищем пол под новой точкой, чтобы сдвиг не оставлял
    // героя парящим над склоном или зажатым в гряде.
    const ground = this.engine.raycastWorld(
      { x: this.body.position.x, y: this.body.position.y + 2.5, z: this.body.position.z },
      { x: this.body.position.x, y: this.body.position.y - 30, z: this.body.position.z },
    );
    if (ground) {
      this.body.position.y = ground.hitPointWorld.y + this.radius * this.scaleFactor + 0.05;
    }
    this.body.velocity.set(0, 0, 0);
    this._spawnDashGhost();
    this.audio?.playBlink();
  }

  // ---------------------------------------------------------------------------
  // RPG: СЕРИАЛИЗАЦИЯ (сохранения)
  // ---------------------------------------------------------------------------

  serialize() {
    return {
      health: Math.round(this.health * 10) / 10,
      sanity: Math.round(this.sanity * 10) / 10,
      inventory: [...this.inventory],
      equippedWeapon: this.equippedWeapon,
      equippedArmor: this.equippedArmor,
      position: {
        x: Math.round(this.body.position.x * 100) / 100,
        y: Math.round(this.body.position.y * 100) / 100,
        z: Math.round(this.body.position.z * 100) / 100,
      },
    };
  }

  /** Восстановление из сохранения. Позицию в мир приводит main (teleportTo). */
  applySerialized(data) {
    if (!data) return;
    this.inventory = Array.isArray(data.inventory)
      ? data.inventory.filter((id) => ITEMS[id])
      : ['butter_knife', 'prisoner_rags'];
    if (!this.inventory.includes('butter_knife')) this.inventory.unshift('butter_knife');
    if (!this.inventory.includes('prisoner_rags')) this.inventory.unshift('prisoner_rags');
    this.equippedWeapon = (ITEMS[data.equippedWeapon]?.slot === 'weapon' && this.inventory.includes(data.equippedWeapon))
      ? data.equippedWeapon : 'butter_knife';
    this.equippedArmor = (ITEMS[data.equippedArmor]?.slot === 'armor' && this.inventory.includes(data.equippedArmor))
      ? data.equippedArmor : 'prisoner_rags';
    this.recalculateStats();
    this.health = clamp(data.health ?? this.maxHealth, 1, this.maxHealth);
    this.sanity = clamp(data.sanity ?? this.maxSanity, 0, this.maxSanity);
    this.stamina = this.maxStamina;
    if (data.position) {
      this.body.position.set(data.position.x, data.position.y, data.position.z);
      this.body.velocity.set(0, 0, 0);
      this.body.wakeUp();
    }
    this.updateEquipmentVisuals();
  }

  /**
   * ШАГ 3: перестройка внешности героя под текущую экипировку.
   * Вызывается из конструктора (стартовый меч) и из equipItem().
   * Ничего не dispose'ится: модели оружия кэшируются и переключаются,
   * материалы перекрашиваются на месте.
   */
  updateEquipmentVisuals() {
    // --- ОДЕЖДА: смирительная рубашка перекрашивает плащ в грязно-белый. ---
    const coatHex = this.equippedArmor === 'straitjacket' ? 0xddccbb : this._coatBaseHex;
    this._coatMaterial.color.setHex(coatHex);
    // КРИТИЧНО: _updateHurtFlash() каждый кадр возвращает материалам
    // userData.baseColor. Если не обновить baseColor, плащ перекрасится
    // обратно через один кадр после смены одежды.
    this._coatMaterial.userData.baseColor.setHex(coatHex);

    // --- ОРУЖИЕ: clear() снимает руку и старую модель, собираем заново. ---
    this.weaponPivot.clear();
    this.weaponPivot.add(this._swordArm);

    // НАКАТ «ОСОБОЕ ОРУЖИЕ»: у каждого клинка своя модель-кэш — та же форма,
    // но свой цвет стали (WEAPON_TINTS) и своя длина (копьё длиннее, нож мини).
    const weaponId = this.equippedWeapon;
    if (!this._weaponModels[weaponId]) {
      this._weaponModels[weaponId] = weaponId === 'flamingo_hammer'
        ? this._buildFlamingoHammer()
        : this._buildMirrorSword(WEAPON_TINTS[weaponId] ?? 0xa4b6bf, WEAPON_LENGTHS[weaponId] ?? 1);
    }
    this.weaponPivot.add(this._weaponModels[weaponId]);
  }

  /**
   * Клинок-универсал (вынесен из _createPlayerVisual): форма общая, но НАКАТ
   * «особого оружия» красит сталь и растит/сжимает оружие по —Z от рукояти.
   */
  _buildMirrorSword(bladeColor = 0xa4b6bf, lengthScale = 1) {
    const steel = this._makeTrackedMaterial(bladeColor);
    const sword = new THREE.Group();
    sword.name = `Blade ${bladeColor.toString(16)}`;
    sword.position.set(0.02, -0.68, -0.16);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.56, 5), this._leatherMaterial);
    grip.rotation.x = Math.PI / 2;
    grip.position.z = -0.28;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.08, 0.06), steel);
    guard.position.z = -0.55;
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.98, 4), steel);
    blade.rotation.x = -Math.PI / 2;
    blade.position.z = -1.08;
    sword.add(grip, guard, blade);
    // Длина клинка — от рукояти вперёд (нож мал и прост, копьё вытягивается).
    sword.scale.set(1, 1, lengthScale);
    return sword;
  }

  /**
   * Фламинго-молот: рукоять, изогнутая розовая шея (дуга тора) и голова-боёк
   * с клювом. Материалы через _makeTrackedMaterial — PS1-jitter и hurt-flash
   * работают на молоте так же, как на остальном теле. Строится один раз:
   * updateEquipmentVisuals() кэширует результат в _weaponModels, поэтому
   * повторные вызовы _makeTrackedMaterial не плодят дубликаты в _visualMaterials.
   */
  _buildFlamingoHammer() {
    const pink = this._makeTrackedMaterial(0xff77aa);
    const darkPink = this._makeTrackedMaterial(0xd14f86);
    const beakDark = this._makeTrackedMaterial(0x2b1b2e);

    const hammer = new THREE.Group();
    hammer.name = 'Flamingo hammer';
    hammer.position.set(0.02, -0.68, -0.16);

    // Рукоять — «ноги» птицы, связанные вместе.
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.72, 5), this._leatherMaterial);
    grip.rotation.x = Math.PI / 2;
    grip.position.z = -0.34;
    hammer.add(grip);

    // Изогнутая шея: дуга тора в вертикальной плоскости YZ. Начинается у конца
    // рукояти, выгибается вверх и вперёд — узнаваемый S-силуэт фламинго.
    const neck = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.055, 5, 9, Math.PI * 1.05), pink);
    neck.rotation.y = Math.PI / 2; // плоскость дуги = YZ (вперёд/вверх)
    neck.position.set(0, 0.32, -0.72);
    hammer.add(neck);

    // Тельце у основания шеи — комок перьев.
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), pink);
    body.position.set(0, -0.02, -0.7);
    body.scale.set(1, 0.85, 1.25);
    hammer.add(body);

    // Голова-боёк: тяжёлый розовый брусок. Именно он «бьёт» — и кусается.
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.46), darkPink);
    head.position.set(0, 0.64, -1.02);
    hammer.add(head);

    // Клюв — загнутый вниз конус, как у настоящего фламинго.
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 4), beakDark);
    beak.rotation.x = -Math.PI / 2 - 0.5; // вперёд и вниз
    beak.position.set(0, 0.56, -1.31);
    hammer.add(beak);

    // Глаз — злой и голодный. MeshBasic + яркий цвет: пусть ловит bloom.
    const eye = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.05, 0.05),
      new THREE.MeshBasicMaterial({ color: 0xffe94a }),
    );
    eye.position.set(0.13, 0.68, -1.05);
    hammer.add(eye);

    return hammer;
  }

  /**
   * @param {number} amount — сырой урон.
   * @param {string} source — имя источника для лога.
   * @param {CANNON.Vec3|{x,z}|null} attackerPosition — позиция бьющего.
   *   Нужна блоку: без неё удар считается «не спереди» и не блокируется
   *   (укус фламинго и бездна приходят без позиции — их блок не держит).
   * @returns {{applied: number, blocked: boolean}} — NPC читает blocked,
   *   чтобы получить микро-оглушение от удара в поднятый блок.
   */
  takeDamage(amount, source = 'неизвестная боль', attackerPosition = null) {
    if (this.isDead) return { applied: 0, blocked: false };

    // СПРИНТ 2, i-frames: во время рывка игрок неуязвим для ФИЗИЧЕСКИХ атак —
    // тех, у которых есть позиция атакующего. Урон без позиции (плата Зеркала,
    // бездна, укус собственного фламинго) НЕ уклоняем: иначе «рывок + [E]»
    // давал бы бесплатную телепортацию, а прыжок в пропасть в кувырке — бессмертие.
    if (this.invulnerabilityTimer > 0 && attackerPosition) {
      return { applied: 0, blocked: false };
    }

    // П.6 «ОТРАЖЕНИЕ» (приём Зеркального клинка): в окне дара любой удар с
    // позицией атакующего возвращается зеркальной яростью (×1.2 урона врагу).
    if (this._artReflectTimer > 0 && attackerPosition) {
      this._artReflectTimer = 0;
      this._spawnSparkBurst(this._getWeaponOrigin(), 0xffffff, 20, 0.5);
      this.audio?.playHit(2.0);
      this.ui.showToast('Отражение! Клинок вернул ярость зеркалом.', 'arcane');
      return { applied: 0, blocked: true, perfectParry: true, parryDamage: Math.max(1, Math.round(amount * 1.2)) };
    }

    // БРОНЯ: data-driven редукция (Смирительная рубашка 0.2, Панцирь 0.65,
    // Плащ из спор 0.85). Редукция применяется ДО округления, чтобы
    // Math.max(1, ...) не съедал скидку на слабых ударах.
    let incoming = amount;
    const armorDef = ITEMS[this.equippedArmor];
    if (armorDef?.damageTaken) incoming *= armorDef.damageTaken;
    // П.7: пепел грызёт плоть (+8%) — пока очаг не согрел тебя (_ashShieldTimer).
    if (this.gameState?.weather === 'ash' && this._ashShieldTimer <= 0) incoming *= 1.08;

    let applied = Math.max(1, Math.round(incoming));
    let blocked = false;

    // СПРИНТ 2, БЛОК [ПКМ]: держим блок + удар пришёл СПЕРЕДИ => Плоть цела,
    // платим Выносливостью (2 ед. за 1 ед. урона). «Спереди» — dot вектора
    // на атакующего и горизонтального взгляда > 0.35 (~сектор 140 градусов).
    if (this.isBlocking && attackerPosition) {
      const toAttackerX = attackerPosition.x - this.body.position.x;
      const toAttackerZ = attackerPosition.z - this.body.position.z;
      const toAttackerLength = Math.max(0.001, Math.hypot(toAttackerX, toAttackerZ));
      const aimLength = Math.max(0.001, Math.hypot(this.aimDirection.x, this.aimDirection.z));
      const dot = (toAttackerX / toAttackerLength) * (this.aimDirection.x / aimLength)
        + (toAttackerZ / toAttackerLength) * (this.aimDirection.z / aimLength);

      if (dot > 0.35) {
        // === PERFECT PARRY: блок нажат менее 0.25 с назад ===
        // Ни урона, ни расхода стамины; враг получит огромное оглушение
        // (NPC.js читает флаг perfectParry из результата).
        if (this._combatClock - this._lastBlockTime < 0.25) {
          this._spawnSparkBurst(this._getWeaponOrigin(), 0xbdf6ff, 16, 0.45);
          this.audio?.playHit(1.7); // звонкий «дзынь» отражённой стали
          this.ui.showToast('ИДЕАЛЬНОЕ ПАРИРОВАНИЕ!', 'arcane');
          // РПГ: «Отражение» (Мечник III) возвращает урон атакующему —
          // NPC читает поле parryDamage из результата.
          return { applied: 0, blocked: true, perfectParry: true, parryDamage: this.mods?.parryDamage ?? 0 };
        }

        const staminaCost = applied * 2;
        if (this.stamina >= staminaCost) {
          // Полный блок: весь урон съеден выносливостью.
          this.stamina -= staminaCost;
          this._spawnSparkBurst(this._getWeaponOrigin(), 0xcfe8ff, 6, 0.3);
          this.ui.showToast(`Блок! ${source} высек искры из стали.`, 'arcane');
          return { applied: 0, blocked: true };
        }
        // Блок ПРОБИТ: остаток стамины гасит часть урона, хвост идёт в Плоть.
        const absorbed = Math.floor(this.stamina / 2);
        this.stamina = 0;
        this.staminaExhaustedFlash = 0.5;
        applied = Math.max(1, applied - absorbed);
        blocked = false; // пробитый блок оглушения врагу НЕ даёт
        this.ui.showToast('Блок пробит! Руки онемели.', 'hurt');
      }
    }

    // ЩИТ РАЗУМА (Маг II): раз в 35 с поглощает один удар до 40 урона.
    // Работает только на удары с позицией (бездну и голодного фламинго
    // разуму не отразить).
    if (applied > 0 && attackerPosition && this.mods?.hasMindShield && this._mindShieldCooldown <= 0) {
      const absorbed = Math.min(40, applied);
      applied -= absorbed;
      this._mindShieldCooldown = 35;
      this._spawnSparkBurst(this._getWeaponOrigin(), 0xb8a8ff, 12, 0.45);
      this.audio?.playHit(1.25);
      this.ui.showToast(`Щит Разума поглотил удар (${absorbed}).`, 'arcane');
      if (applied <= 0) return { applied: 0, blocked: false, shielded: true };
    }

    this.health = Math.max(0, this.health - applied);
    this.hurtFlash = 0.18;
    // СПРИНТ 4: боль игрока — тот же playHit, но октавой ниже: телесный тумак.
    this.audio?.playHit(0.6);
    // П.10: боль трясёт кадр (слегка — ощущение, а не тошнота).
    if (applied >= 5) this.onJuice?.('hurt', this.body.position);
    this.ui.showToast(`${source}: -${applied} плоти.`, 'hurt');

    if (this.health <= 0) {
      this.isDead = true;
      this.body.velocity.set(0, 0, 0);
      this.setControlsEnabled(false);
      this.ui.showDeath();
      if (document.pointerLockElement === this.engine.renderer.domElement) document.exitPointerLock();
    }
    return { applied, blocked };
  }

  respawn() {
    this.health = this.maxHealth;
    this.stamina = this.maxStamina;    // дыхание возвращается вместе с телом
    this.isDashing = false;
    this.dashTime = 0;
    this.invulnerabilityTimer = 0;
    this._blockHeld = false;
    this._lmbHeld = false;
    this.isChargingAttack = false;
    this._isSprinting = false;
    this.comboStep = 1;
    this._comboNext = 1;
    this.comboResetTimer = 0;
    this.sanity = this.maxSanity;      // смерть «обнуляет» безумие вместе с телом
    if (this.scaleFactor !== 1) this._applyScale(1); // и возвращает нормальный размер
    this.isDead = false;
    this.body.position.set(this.spawn.x, this.spawn.y, this.spawn.z);
    this.body.velocity.set(0, 0, 0);
    this.body.angularVelocity.set(0, 0, 0);
    this.body.wakeUp();
    this.root.rotation.set(0, this.yaw, 0);
    this.clearTarget();
    this.ui.hideDeath();
    this.ui.setFocusGate(true);
    this.ui.showToast('Осколки снова сложились в тело.', 'arcane');
    this.controlsEnabled = true;
  }

  _updateGroundedState(delta = 0.016) {
    this.wasGrounded = this.isGrounded;
    // Радиус тела зависит от текущего масштаба, иначе гигант «висел бы» в
    // воздухе, а насекомое считало бы себя вечно приземлённым.
    const scaledRadius = this.radius * this.scaleFactor;
    // БАГ-ФИКС №31: щуп чуть длиннее — на PSX-фацетном склоне луч часто
    // проскакивал между гранью и кромкой треугольников.
    const probe = Math.max(0.08, 0.26 * this.scaleFactor);
    const from = { x: this.body.position.x, y: this.body.position.y + 0.03, z: this.body.position.z };
    const to = { x: this.body.position.x, y: this.body.position.y - scaledRadius - probe, z: this.body.position.z };
    const hit = this.engine.raycastWorld(from, to);
    const raw = Boolean(hit) && this.body.velocity.y <= 1.45;
    // БАГ-ФИКС №31: COYOTE-TIME 0.16 с. На подъёмах тело пару кадров теряло
    // луч (сфера скачет по фацетам) — isGrounded мигал, анимация шага рвалась
    // в «воздушную» позу и ключилась фальш-атака «в полёте» без прыжка.
    // Койот держит стойку до возврата контакта, прыжок его не ломает (vy>1.45).
    if (raw) this._groundCoyote = 0.16;
    else this._groundCoyote = Math.max(0, (this._groundCoyote ?? 0) - delta);
    this.isGrounded = (raw || this._groundCoyote > 0) && this.body.velocity.y <= 1.45;
    // Точка опоры для «пина» в стойке (см. анти-прыгун в prePhysics).
    if (hit) this._groundContactY = hit.hitPointWorld.y;
  }

  _steerVelocity(targetX, targetZ, delta, acceleration) {
    const maxChange = acceleration * delta;
    this.body.velocity.x += clamp(targetX - this.body.velocity.x, -maxChange, maxChange);
    this.body.velocity.z += clamp(targetZ - this.body.velocity.z, -maxChange, maxChange);
  }

  _updateTargetValidity(enemies) {
    if (!this.target) return;
    const tooFar = horizontalDistance(this.body.position, this.target.body.position) > 27;
    if (!this.target.isAlive || tooFar || !enemies.includes(this.target)) {
      this.target = null;
      this.ui.showToast('Замок цели рассыпался.', 'arcane');
    }
  }

  _updateMeleeAnimation(delta, enemies) {
    if (this.attackTime <= 0) {
      // ФАЗА ЗАРЯДА: оружие оттянуто за спину и мелко дрожит от напряжения.
      if (this.isChargingAttack) {
        this.weaponPivot.rotation.x = damp(this.weaponPivot.rotation.x, -1.95, 14, delta)
          + Math.sin(this._combatClock * 42) * 0.025;
        this.weaponPivot.rotation.y = damp(this.weaponPivot.rotation.y, 0.85, 14, delta);
        this.weaponPivot.rotation.z = damp(this.weaponPivot.rotation.z, 0.4, 14, delta);
        return;
      }
      // ШАГ 3 (СПРИНТ 2): поза блока. Оружие поднимается поперёк корпуса и
      // закрывает героя спереди. Работает и для клинка, и для фламинго-молота —
      // мы вращаем pivot, а не конкретную модель.
      if (this.isBlocking) {
        this.weaponPivot.rotation.x = damp(this.weaponPivot.rotation.x, -1.05, 18, delta);
        this.weaponPivot.rotation.y = damp(this.weaponPivot.rotation.y, 0.95, 18, delta);
        this.weaponPivot.rotation.z = damp(this.weaponPivot.rotation.z, 0.55, 18, delta);
        return;
      }
      this.weaponPivot.rotation.x = damp(this.weaponPivot.rotation.x, -0.35, 15, delta);
      this.weaponPivot.rotation.y = damp(this.weaponPivot.rotation.y, 0.14, 15, delta);
      this.weaponPivot.rotation.z = damp(this.weaponPivot.rotation.z, 0.12, 15, delta);
      return;
    }

    const previous = this.attackTime;
    this.attackTime = Math.max(0, this.attackTime - delta);
    // Длительность у взмахов разная — прогресс считаем от attackDuration.
    const progress = 1 - this.attackTime / this.attackDuration;

    // ===== ШАГ 4 (РЕФАКТОРИНГ): ТРИ ФАЗЫ С НЕЛИНЕЙНЫМИ КРИВЫМИ =====
    // Wind-up (0..30%): медленный отвод оружия назад (easeOutQuad — быстрое
    //   начало, вязкое окончание: рука «взводится»).
    // Swing (30..45%): молниеносный проход по дуге (easeOutCubic на коротком
    //   окне — почти мгновенный старт и жёсткое торможение в точке импакта).
    // Recovery (45..100%): ленивый возврат в стойку (easeInOutQuad).
    // Позы (REST/WINDUP/IMPACT) — константы модуля ATTACK_POSES, ноль аллокаций.
    const poses = ATTACK_POSES[this._poseKey] ?? ATTACK_POSES.step1;
    const rotation = this.weaponPivot.rotation;
    if (progress < 0.3) {
      const t = easeOutQuad(progress / 0.3);
      rotation.x = lerp(REST_POSE[0], poses.windup[0], t);
      rotation.y = lerp(REST_POSE[1], poses.windup[1], t);
      rotation.z = lerp(REST_POSE[2], poses.windup[2], t);
    } else if (progress < 0.45) {
      const t = easeOutCubic((progress - 0.3) / 0.15);
      rotation.x = lerp(poses.windup[0], poses.impact[0], t);
      rotation.y = lerp(poses.windup[1], poses.impact[1], t);
      rotation.z = lerp(poses.windup[2], poses.impact[2], t);
    } else {
      const t = easeInOutQuad((progress - 0.45) / 0.55);
      rotation.x = lerp(poses.impact[0], REST_POSE[0], t);
      rotation.y = lerp(poses.impact[1], REST_POSE[1], t);
      rotation.z = lerp(poses.impact[2], REST_POSE[2], t);
    }

    // Момент попадания — середина фазы Swing: оружие на максимальной скорости.
    const hitMoment = 0.38;
    if (!this.attackHitCommitted && progress >= hitMoment) {
      this.attackHitCommitted = true;
      const victim = this._findMeleeCandidate(enemies);
      if (victim) {
        // === ПОПАДАНИЕ: только здесь серия имеет право продвинуться ===
        if (this.attackKind === 'combo' && !this._exhaustedSwing) {
          this._comboNext = this.comboStep >= 3 ? 1 : this.comboStep + 1;
          // RPG: «Второе дыхание» (Мечник II) удлиняет окно продолжения серии.
          this.comboResetTimer = this.mods?.comboWindow ?? 1.0;
        } else {
          this._comboNext = 1; // тяжёлая и истощённые взмахи серию не ведут
        }

        // RPG: базовый урон уже включает урон оружия и все %-модификаторы
        // (сила, навыки, выбор Истины) — heсчитан в recalculateStats().
        const isHammer = this.equippedWeapon === 'flamingo_hammer';
        let damage = this.meleeDamage;
        // Множитель вида удара: тяжёлая (x2.5/x3 палач), финишер (x1.5/x2
        // с «Мастером клинка»), остальное x1.
        if (this.attackKind === 'heavy') damage *= this._heavyDamageMult;
        else if (this.isFinisherAttack) damage *= (this.mods?.finisherMult ?? 1.5);
        // ИСТОЩЕНИЕ: -30% урона.
        if (this._exhaustedSwing) damage *= 0.7;

        // П.3: РАЗГОННЫЙ ВЗМАХ. В первые 0.45 с после рывка удар сильнее.
        if (this._dashBoostTimer > 0) {
          this._dashBoostTimer = 0;
          damage *= 1.3;
        }

        // П.6 «ФОКУС ПРИЧИНЫ» (приём Призматического осколка): первый удар в
        // окне дара — удвоенный и гарантированно критический.
        let artFocusCrit = false;
        if (this._artFocusTimer > 0) {
          this._artFocusTimer = 0;
          damage *= 2;
          artFocusCrit = true;
        }

        // П.5: СТЕЛС-КРИТ. Первый удар из Тени по НЕЗАМЕТИВШЕМУ врагу — ×3.
        // Тень гаснет об клинок, а враг мгновенно понимает, что случилось
        // (шкала подозрения ставится в полон — без ребят-и-ваниль).
        let stealthCrit = false;
        if (this.stealthTimer > 0 && !victim._alerted) {
          stealthCrit = true;
          damage *= 3;
          this.stealthTimer = 0;
          victim._suspicion = 1;
          this.ui.showToast('Удар из Тени! ×3', 'arcane');
        }

        // КРИТ (стат + «Точность» + «Знак измены»; недоступен в истощении).
        // НАКАТ: множитель крита — из оружия (Призма режет в ×2.7).
        // Стелс-крит уже умножен втрое — второй раз множитель не прыгает.
        const isCrit = artFocusCrit || stealthCrit
          || (!this._exhaustedSwing && Math.random() < (this.mods?.critChance ?? 0.15));
        if (isCrit) {
          if (!stealthCrit) damage *= (ITEMS[this.equippedWeapon]?.critMult ?? 2);
          this.hurtFlash = Math.max(this.hurtFlash, 0.3);
          this._spawnSparkBurst(victim.hitPosition, 0xffffff, 18, 0.6);
          this._spawnSparkBurst(victim.hitPosition, 0xff3b4c, 14, 0.5);
          // П.10: у крита свой голос и свой удар по камере.
          this.audio?.playCrit?.();
          this.onJuice?.('crit', victim.hitPosition);
        }
        // ХИЩНИК (Ловкач IV): удар в спину врага — x1.5 урона.
        // «В спину» = игрок находится позади направления взгляда врага.
        if (!this._exhaustedSwing && (this.mods?.backstabMult ?? 1) > 1 && victim.yaw !== undefined
          && this.attackKind !== 'heavy') {
          const fx = -Math.sin(victim.yaw);
          const fz = -Math.cos(victim.yaw);
          const px = this.body.position.x - victim.body.position.x;
          const pz = this.body.position.z - victim.body.position.z;
          const pl = Math.max(0.001, Math.hypot(px, pz));
          if ((fx * px + fz * pz) / pl < -0.35) {
            damage *= this.mods.backstabMult;
            this.ui.showToast('Удар в спину! Хищник доволен.', 'arcane');
          }
        }

        // П.4: ДОБИВАНИЕ по оглушённому встречным ударом — рана вдвое шире.
        if (victim._strikeStunned > 0) {
          damage *= 2;
          this._spawnSparkBurst(victim.hitPosition, 0xbdf6ff, 12, 0.5);
          this.ui.showToast('Добивание оглушённого! ×2', 'arcane');
        }

        // СПРИНТ 4: искажённый звук контакта. Крит бьёт выше и злее.
        this.audio?.playHit(isCrit ? 1.35 : 1);
        // П.10: тяжёлая атака попала — мир замечает (hit-stop + скриншейк).
        if (this.attackKind === 'heavy') this.onJuice?.('heavy', victim.hitPosition);

        // ШАГ 5: NPC получает вид удара и позицию бьющего — для отброса.
        // Тяжёлая атака игнорирует блок врагов (options.ignoresBlock) и
        // отбрасывает значительно сильнее финишера.
        const result = victim.takeDamage(damage, isHammer ? 'фламинго-молот' : 'осколок клинка', {
          isFinisher: this.isFinisherAttack,
          isHeavy: this.attackKind === 'heavy',
          ignoresBlock: this.attackKind === 'heavy',
          attackerX: this.body.position.x,
          attackerZ: this.body.position.z,
        });
        // RPG: КРОВАВЫЙ КЛИНОК — 15% урона возвращается плотью.
        if (this.equippedWeapon === 'blood_saber' && result.applied > 0) {
          this.health = Math.min(this.maxHealth, this.health + result.applied * 0.15);
        }
        // П.6 «Красная жатва» (приём Кровавого клинка): +30% жатвы в окне дара.
        if (this._artLifestealTimer > 0 && result.applied > 0) {
          this.health = Math.min(this.maxHealth, this.health + result.applied * 0.3);
        }
        // П.12: ЧЁРНОЕ ЛЕЗВИЕ — каждый нанесённый удар выпивает каплю плоти
        // хозяина (но клинок не убивает того, кому служит: пол 5 HP).
        if (this.equippedWeapon === 'cursed_blade' && result.applied > 0) {
          this.health = Math.max(5, this.health - 1);
        }
        // RPG: КРОВАВЫЙ ЯД (сломанный Осколок Желания) — кровотечение 5 с.
        if (this.mods?.bleedOnHit && result.applied > 0 && victim.isAlive) {
          victim.bleedTime = Math.max(victim.bleedTime, 5);
          victim.bleedDps = Math.max(victim.bleedDps, result.applied * 0.12);
        }
        // НАКАТ: СОННЫЙ РЫДАЛЬ — 35% ударов оставляют неспящую рану (4 с).
        if (this.equippedWeapon === 'dream_shiv' && result.applied > 0 && victim.isAlive && Math.random() < 0.35) {
          victim.bleedTime = Math.max(victim.bleedTime, 4);
          victim.bleedDps = Math.max(victim.bleedDps, result.applied * 0.16);
          this.ui.showToast('Рыдаль оставил неспящую рану.', 'arcane');
        }
        if (!isCrit) {
          this._spawnSparkBurst(
            victim.hitPosition,
            this.isFinisherAttack ? 0xffe3f2 : (isHammer ? 0xff9ec4 : 0xffc177),
            this.attackKind === 'heavy' ? 15 : (this.isFinisherAttack ? 16 : 8),
            this.attackKind === 'heavy' ? 0.55 : 0.42,
          );
        }
        if (result.died) {
          this.onJuice?.('kill', victim.hitPosition); // п.10: финальная точка — +GPU-фонтан
          this.ui.showToast('Клинок нашёл конец безумной истории.', 'arcane');
          this.clearTarget();
        }
      } else {
        // === ПРОМАХ (WHIFF): серия обнуляется. Следующий взмах — базовый. ===
        this._comboNext = 1;
        this.comboResetTimer = 0;
        this._spawnSparkBurst(
          new THREE.Vector3(this.body.position.x, this.body.position.y + 0.9, this.body.position.z)
            .addScaledVector(this.attackDirection, 1.28),
          0x9a6cce,
          4,
          0.23,
        );
      }
    }

    if (previous > 0 && this.attackTime === 0) {
      this.weaponPivot.rotation.set(-0.35, 0.14, 0.12);
      this.isFinisherAttack = false;
    }
  }

  _findMeleeCandidate(enemies) {
    return enemies
      .filter((enemy) => enemy.isAlive && !enemy.isAlly && this._isWithinMeleeArc(enemy))
      .sort((a, b) => horizontalDistance(this.body.position, a.body.position) - horizontalDistance(this.body.position, b.body.position))[0] ?? null;
  }

  _isWithinMeleeArc(enemy) {
    const dx = enemy.body.position.x - this.body.position.x;
    const dz = enemy.body.position.z - this.body.position.z;
    const distance = Math.hypot(dx, dz);
    // Досягаемость клинка растёт и сжимается вместе с телом игрока.
    // НАКАТ «ОСОБОЕ ОРУЖИЕ»: копьё тянется на 45% дальше (reach из реестра).
    const reach = ITEMS[this.equippedWeapon]?.reach ?? 1;
    if (distance > 2.18 * this.scaleFactor * reach) return false;
    const dot = (dx / Math.max(distance, 0.001)) * this.attackDirection.x
      + (dz / Math.max(distance, 0.001)) * this.attackDirection.z;
    return dot > 0.28;
  }

  _updateProjectiles(delta, enemies) {
    for (let index = this.projectiles.length - 1; index >= 0; index -= 1) {
      const projectile = this.projectiles[index];
      projectile.life -= delta;
      projectile.mesh.position.set(projectile.body.position.x, projectile.body.position.y, projectile.body.position.z);
      projectile.mesh.rotation.x += delta * projectile.spin;
      projectile.mesh.rotation.y += delta * projectile.spin * 0.7;

      const current = projectile.mesh.position;
      let impacted = false;
      for (const enemy of enemies) {
        if (!enemy.isAlive || enemy.isAlly) continue;
        const distance = current.distanceTo(enemy.hitPosition);
        if (distance < 0.72 * Math.max(0.55, enemy.scaleFactor)) {
          // П.6: приём «Тройной сонный бросок» — снаряды-рыдали (урон + рана).
          if (projectile.kind === 'shiv') {
            const res = enemy.takeDamage(projectile.damage ?? 8, 'сонный бросок');
            if (res.applied > 0 && enemy.isAlive) {
              enemy.bleedTime = Math.max(enemy.bleedTime, 4);
              enemy.bleedDps = Math.max(enemy.bleedDps, res.applied * 0.16);
            }
            this._spawnSparkBurst(enemy.hitPosition, 0x86ffa4, 12, 0.5);
            this.audio?.playHit(1.2);
            this._removeProjectile(index);
            impacted = true;
            break;
          }
          // RPG: интеллект/Архимаг/Призма усиливают магию; Хранители 30+
          // и «Архимаг» удлиняют сжатие.
          const shrinkDur = (this.mods?.shrinkDuration ?? 12)
            + ((this.gameState?.reputation?.timekeepers ?? 0) >= 30 ? 6 : 0);
          enemy.applyShrink(shrinkDur);
          enemy.takeDamage(Math.max(1, Math.round(5 * (this.mods?.spellDamageMult ?? 1) * (this.mods?.damageOwnedMult ?? 1))), 'сгусток маленькой мысли');
          this._spawnSparkBurst(enemy.hitPosition, 0xc8ff8a, 12, 0.56);
          this._removeProjectile(index);
          impacted = true;
          break;
        }
      }
      if (impacted) continue;

      const hitWall = this.engine.raycastWorld(projectile.lastPosition, current);
      if (hitWall || projectile.life <= 0 || current.y < -0.5) {
        this._spawnSparkBurst(current.clone(), 0xa56cec, 8, 0.35);
        this._removeProjectile(index);
        continue;
      }
      projectile.lastPosition.copy(current);
    }
  }

  _removeProjectile(index) {
    const projectile = this.projectiles[index];
    this.engine.physicsWorld.removeBody(projectile.body);
    this.engine.scene.remove(projectile.mesh);
    projectile.mesh.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) object.material.dispose();
    });
    this.projectiles.splice(index, 1);
  }

  /**
   * GHOST TRAIL рывка: полупрозрачный неоновый слепок текущей ПОЗЫ героя.
   *
   * Три подводных камня three.js, учтённых здесь:
   * 1) root.clone() ШАРИТ материалы с оригиналом — перекраска клона перекрасила
   *    бы самого игрока. Поэтому всем мешам клона назначается ОДИН новый
   *    ghost-материал (заодно фейд = одно обновление opacity).
   * 2) Клон содержит PointLight фонаря: второй свет в сцене = рекомпиляция
   *    всех шейдеров и фриз. Свет (и спрайты) из клона ВЫРЕЗАЮТСЯ.
   * 3) Геометрия у клона ОБЩАЯ с игроком — в _updateEffects призраки
   *    подчёркнуто НЕ делают geometry.dispose() (см. guard там).
   */
  /**
   * GHOST TRAIL рывка. plain=true — серое «размытие» Перескока (короче живёт),
   * plain=false — неоновый шлейф Стеклянного Разгона (бирюза/фиолетовый).
   */
  _spawnDashGhost(plain = false) {
    const ghost = this.root.clone(true);
    // Чередуем неон: бирюза / фиолет — шлейф переливается. Перескок — серый туман.
    const neon = plain ? 0x9a93a8 : ((this.effects.length & 1) === 0 ? 0x59f2d6 : 0xb26bff);
    const ghostMaterial = new THREE.MeshBasicMaterial({
      color: neon,
      transparent: true,
      opacity: plain ? 0.24 : 0.4,
      depthWrite: false,
    });

    _ghostStripList.length = 0;
    ghost.traverse((object) => {
      if (object.isLight || object.isSprite) _ghostStripList.push(object);
      else if (object.isMesh) object.material = ghostMaterial;
    });
    for (let i = 0; i < _ghostStripList.length; i += 1) {
      _ghostStripList[i].removeFromParent();
    }
    _ghostStripList.length = 0;

    this.engine.scene.add(ghost);
    const life = plain ? 0.26 : 0.4;
    this.effects.push({
      type: 'ghost', mesh: ghost, material: ghostMaterial, life, maxLife: life,
      baseOpacity: plain ? 0.24 : 0.4,
    });
  }

  _spawnMeleeArc(direction) {
    const group = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({
      color: 0xc890ff,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.052, 4, 11, Math.PI * 1.18), material);
    arc.rotation.z = -Math.PI * 0.58;
    group.add(arc);
    const s = this.scaleFactor;
    group.scale.setScalar(s);
    group.position.set(
      this.body.position.x + direction.x * 0.95 * s,
      this.body.position.y + 0.88 * s,
      this.body.position.z + direction.z * 0.95 * s,
    );
    group.lookAt(group.position.x + direction.x, group.position.y, group.position.z + direction.z);
    this.engine.scene.add(group);
    this.effects.push({ type: 'arc', mesh: group, material, direction: direction.clone(), life: 0.26, maxLife: 0.26 });
  }

  _spawnSparkBurst(position, color, count = 7, life = 0.4) {
    const positions = new Float32Array(count * 3);
    const velocities = [];
    for (let index = 0; index < count; index += 1) {
      const offset = index * 3;
      positions[offset] = position.x;
      positions[offset + 1] = position.y;
      positions[offset + 2] = position.z;
      const angle = (index / count) * Math.PI * 2 + Math.random() * 0.4;
      velocities.push(new THREE.Vector3(
        Math.cos(angle) * (1.1 + Math.random() * 1.4),
        0.25 + Math.random() * 1.55,
        Math.sin(angle) * (1.1 + Math.random() * 1.4),
      ));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color,
      size: 0.1,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sparks = new THREE.Points(geometry, material);
    this.engine.scene.add(sparks);
    this.effects.push({ type: 'sparks', mesh: sparks, material, velocities, life, maxLife: life });
  }

  _updateEffects(delta) {
    for (let index = this.effects.length - 1; index >= 0; index -= 1) {
      const effect = this.effects[index];
      effect.life -= delta;
      const progress = 1 - Math.max(0, effect.life) / effect.maxLife;
      if (effect.type === 'ghost') {
        // Призрак не двигается — просто тает. Одно присваивание opacity
        // (материал общий для всех мешей клона).
        effect.material.opacity = (effect.baseOpacity ?? 0.4) * Math.max(0, 1 - progress);
        if (effect.life <= 0) {
          this.engine.scene.remove(effect.mesh);
          effect.material.dispose(); // геометрия ОБЩАЯ с игроком — НЕ трогаем!
          this.effects.splice(index, 1);
        }
        continue;
      }
      if (effect.type === 'arc') {
        effect.mesh.scale.setScalar(0.7 + progress * 0.82);
        effect.mesh.position.addScaledVector(effect.direction, delta * 1.9);
        effect.mesh.rotation.z += delta * 2.6;
      } else if (effect.type === 'sparks') {
        const positions = effect.mesh.geometry.getAttribute('position');
        for (let point = 0; point < positions.count; point += 1) {
          const velocity = effect.velocities[point];
          positions.array[point * 3] += velocity.x * delta;
          positions.array[point * 3 + 1] += velocity.y * delta;
          positions.array[point * 3 + 2] += velocity.z * delta;
          velocity.y -= 3.2 * delta;
        }
        positions.needsUpdate = true;
        effect.mesh.scale.setScalar(1 - progress * 0.35);
      }
      effect.material.opacity = Math.max(0, 1 - progress) * (effect.type === 'arc' ? 0.78 : 0.9);

      if (effect.life <= 0) {
        this.engine.scene.remove(effect.mesh);
        effect.mesh.traverse((object) => object.geometry?.dispose());
        effect.material.dispose();
        this.effects.splice(index, 1);
      }
    }
  }

  _updateLocomotionAnimation(delta) {
    const speed = Math.hypot(this.body.velocity.x, this.body.velocity.z);
    // ФИКС АНИМАЦИИ СКЕЙЛИНГА: каденс от скорости ОТНОСИТЕЛЬНО размера ног.
    // Раньше гигант на 12.5 м/с молотил ногами в потолок капа (13), а
    // насекомое на 1.5 м/с вяло гребло. Деление на scaleFactor нормализует:
    // шаг гиганта редкий и размашистый (метры за шаг), лапки насекомого
    // перебирают с тем же живым ритмом — а фактическая скорость не тронута.
    // Бонус: звук шагов (playFootstep) привязан к walkPhase и автоматически
    // получает правильный редкий/частый ритм.
    const strideRate = this.isGrounded ? Math.min(13, (speed / this.scaleFactor) * 2.35) : 2;
    this.walkPhase += delta * strideRate;
    const stride = this.isGrounded ? Math.sin(this.walkPhase) * Math.min(0.66, speed * 0.13) : 0.2;

    // СПРИНТ 4: шаги. Смена знака sin(walkPhase) — момент, когда одна из ног
    // «встречает землю» (двe смены за цикл = два шага). Звучим только когда
    // реально идём по земле; в рывке шагов нет — там свой «вжух».
    const strideSign = Math.sin(this.walkPhase) >= 0 ? 1 : -1;
    if (strideSign !== this._lastStrideSign) {
      this._lastStrideSign = strideSign;
      if (this.isGrounded && speed > 1.4 && !this.isDashing) {
        // ШАГИ ПО МАТЕРИАЛАМ: поверхность и громкость от скорости — из main.
        const surface = this.surfaceProvider?.() ?? 'stone';
        this.audio?.playFootstep(surface, Math.min(1.6, speed / 5));
      }
    }
    this.leftLeg.rotation.x = stride;
    this.rightLeg.rotation.x = -stride;
    this.freeArm.rotation.x = -stride * 0.72;
    this.root.position.y += Math.abs(Math.sin(this.walkPhase)) * Math.min(0.034, speed * 0.006);

    const airFactor = clamp(1 - Math.max(0, this.body.position.y - this.radius) * 0.7, 0.35, 1);
    this.shadow.scale.set(airFactor, airFactor, airFactor);
    this.shadow.material.opacity = this.isGrounded ? 0.38 : 0.16;
  }

  _updateHurtFlash(delta) {
    this.hurtFlash = Math.max(0, this.hurtFlash - delta);
    for (const material of this._visualMaterials) {
      if (this.hurtFlash > 0) material.color.setRGB(1, 0.3, 0.34);
      else material.color.copy(material.userData.baseColor);
    }
  }

  _updateCamera(delta) {
    this._refreshAimDirection();
    const aim = this.aimDirection;
    this._horizontalAim.set(aim.x, 0, aim.z).normalize();
    const rightX = -this._horizontalAim.z;
    const rightZ = this._horizontalAim.x;

    // ВСЕ вертикальные и плечевые смещения умножаются на масштаб игрока:
    // насекомое получает камеру у самой земли (травинки становятся деревьями),
    // гигант — операторский кран из-под облаков. Дистанция отъезда тоже
    // масштабируется, иначе гигант заслонял бы собой весь кадр.
    const s = this.scaleFactor;

    // Камера находится за правым плечом и смотрит далеко в линию прицела. Герой
    // остаётся ниже и левее reticle, а не перекрывает его своим телом.
    this._cameraPivot.set(this.body.position.x, this.body.position.y + 1.15 * s, this.body.position.z);
    this._cameraAnchor.set(
      this._cameraPivot.x + rightX * 0.38 * s,
      this._cameraPivot.y + 0.08 * s,
      this._cameraPivot.z + rightZ * 0.38 * s,
    );
    const boomLength = 5.7 * s;
    this._cameraGoal.set(
      this._cameraAnchor.x - aim.x * boomLength,
      this._cameraAnchor.y - aim.y * boomLength + 1.12 * s,
      this._cameraAnchor.z - aim.z * boomLength,
    );

    const obstruction = this.engine.raycastWorld(this._cameraAnchor, this._cameraGoal);
    if (obstruction) {
      this._cameraRayDirection.copy(this._cameraGoal).sub(this._cameraAnchor).normalize();
      this._cameraGoal.set(
        obstruction.hitPointWorld.x - this._cameraRayDirection.x * 0.18,
        obstruction.hitPointWorld.y - this._cameraRayDirection.y * 0.18,
        obstruction.hitPointWorld.z - this._cameraRayDirection.z * 0.18,
      );
    }

    // Камера намеренно без follow-lag: положение берётся из уже решённой Cannon
    // физики текущего кадра, поэтому она не «догоняет» тело и не плавает за ним.
    this.engine.camera.position.copy(this._cameraGoal);

    // П.4: ДЫХАНИЕ КАМЕРЫ. В покое кадр мягко «дышит» ±1.5 см по вертикали
    // и терц-микрокреном; на бегу затухает до фона — прицел не гуляет.
    const camH = Math.hypot(this.body.velocity.x, this.body.velocity.z);
    const breathIdle = camH < 0.45 * this.scaleFactor ? 1 : 0.26;
    this._breathT += delta * (0.85 + Math.min(camH / Math.max(this.scaleFactor, 0.001), 5) * 0.09);
    this._breathIdle = breathIdle;
    this.engine.camera.position.y += Math.sin(this._breathT * Math.PI * 0.5) * 0.016 * breathIdle * this.scaleFactor;

    this._cameraLookTarget.copy(this.engine.camera.position).addScaledVector(aim, 35);
    this.engine.camera.lookAt(this._cameraLookTarget);
    this.engine.camera.rotation.z += Math.sin(this._breathT * 0.63) * 0.0032 * breathIdle; // микрокрен

    // Это физический луч через центр экрана. Он используется магией, поэтому
    // сгусток стартует у руки, но приходит ровно туда, куда смотрит reticle.
    this.engine.camera.getWorldDirection(this._cameraForward);
    this._rayEnd.copy(this.engine.camera.position).addScaledVector(this._cameraForward, 38);
    const hit = this.engine.raycastWorld(this.engine.camera.position, this._rayEnd);
    if (hit) this.aimPoint.set(hit.hitPointWorld.x, hit.hitPointWorld.y, hit.hitPointWorld.z);
    else this.aimPoint.copy(this._rayEnd);
  }

  /**
   * БАГ-ФИКС №30: «инерция оружия» (п.4) УДАЛЕНА по докладу игрока: рука
   * отставала от тела при повороте камеры и читалась как «правая рука
   * приклеена к камере». Pivot теперь гвоздями приколочен к базовой позе;
   * свободный position-канал больше никто не гоняет. Боевые анимации крутят
   * rotation, им это безразлично.
   */
  _updateWeaponLag() {
    const piv = this.weaponPivot.position;
    piv.x = this._weaponBaseX;
    piv.y = this._weaponBaseY;
  }

  _updateInteractionPrompt(dialogueNpcs) {
    if (this.ui.isBlockingInput() || this.isDead) {
      this.ui.setPrompt('');
      return;
    }
    const nearby = dialogueNpcs.find(
      (npc) => horizontalDistance(this.body.position, npc.position) <= npc.interactionRadius,
    );
    if (nearby) {
      this.ui.setPrompt(`[E] поговорить: ${nearby.name}`);
    } else if (this.nearbyPickup) {
      this.ui.setPrompt(`[E] подобрать: ${this.nearbyPickup.name}`);
    } else if (this.nearbyMirror) {
      this.ui.setPrompt('[E] шагнуть в Великое Зеркало — плата: 30 плоти, 20 рассудка');
    } else if (this.nearbyChest) {
      this.ui.setPrompt('[E] вскрыть клетку — плата: 15 плоти');
    } else if (this.nearbyMushroom) {
      this.ui.setPrompt('[E] съесть светящийся гриб — реальность не одобрит');
    } else if (this.nearbyHarvest) {
      this.ui.setPrompt(`[E] ${this.nearbyHarvestLabel || 'собрать ресурс'}`);
    } else if (this.nearbyHaven) {
      this.ui.setPrompt('[E] отдохнуть у очага: +8 часов сна, +40 плоти · [T] котелок — сварить из припасов');
    } else if (this.nearbyPetFeed) {
      this.ui.setPrompt('[E] угостить Споровичка слезой — он растёт от этого (лечит, а потом и кусается)');
    } else if (this.nearbyInteractable) {
      this.ui.setPrompt(`[E] ${this.nearbyInteractable.prompt ?? this.nearbyInteractable.label}`);
    } else if (this.target?.isAlive) {
      this.ui.setPrompt('[ЛКМ] атака клинком  •  [F] сгусток мысли  •  [TAB] снять замок');
    } else if (!this.inputCaptured || document.activeElement !== this.engine.renderer.domElement) {
      this.ui.setPrompt('[КЛИК ПО МИРУ] взять управление');
    } else { 
      this.ui.setPrompt('');
    }
  }

  _syncVisualFromBody() {
    this.root.position.set(
      this.body.position.x,
      this.body.position.y - this.radius * this.scaleFactor,
      this.body.position.z,
    );
    this.root.rotation.y = this.yaw;
  }

  _getWeaponOrigin() {
    const s = this.scaleFactor;
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    return new THREE.Vector3(
      this.body.position.x + (rightX * 0.42 + forwardX * 0.28) * s,
      this.body.position.y + 0.97 * s,
      this.body.position.z + (rightZ * 0.42 + forwardZ * 0.28) * s,
    );
  }

  _notifyPointerLockFallback() {
    if (this.pointerLockWarningShown) return;
    this.pointerLockWarningShown = true;
    this.ui.showToast('Мышь не захвачена: удерживай ЛКМ и веди её для обзора. WASD работает.', 'hurt');
  }

  _refreshAimDirection() {
    const horizontal = Math.cos(this.cameraPitch);
    this.aimDirection.set(
      -Math.sin(this.cameraYaw) * horizontal,
      Math.sin(this.cameraPitch),
      -Math.cos(this.cameraYaw) * horizontal,
    ).normalize();
  }

  _isHeld(...codes) {
    return codes.some((code) => this.keys.has(code));
  }

  _createPlayerVisual() {
    const root = new THREE.Group();
    const coat = this._makeTrackedMaterial(0x3b5165);
    const leather = this._makeTrackedMaterial(0x76534b);
    const skin = this._makeTrackedMaterial(0xc5a28a);
    const steel = this._makeTrackedMaterial(0xa4b6bf);
    const magicEye = new THREE.MeshBasicMaterial({ color: 0xbef579 });

    // Ссылки для updateEquipmentVisuals(): смена экипировки перекрашивает и
    // пересобирает существующие материалы, а не создаёт новые (PS1-эффект и
    // hurt-flash уже подключены к этим экземплярам).
    this._coatMaterial = coat;
    this._leatherMaterial = leather;
    this._steelMaterial = steel;
    this._coatBaseHex = 0x3b5165;

    const shadowTexture = this.engine.createPixelTexture(16, 16, (ctx) => {
      ctx.clearRect(0, 0, 16, 16);
      for (let y = 2; y < 14; y += 1) {
        for (let x = 1; x < 15; x += 1) {
          const dx = (x - 7.5) / 7.2;
          const dy = (y - 7.5) / 4.4;
          if (dx * dx + dy * dy < 1) {
            ctx.fillStyle = (x + y) % 3 === 0 ? 'rgba(9, 2, 13, 0.72)' : 'rgba(9, 2, 13, 0.42)';
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    });
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.05),
      new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    root.add(this.shadow);

    const boots = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.31, 0.92, 5), leather);
    boots.position.y = 0.46;
    root.add(boots);
    const coatBody = new THREE.Mesh(new THREE.ConeGeometry(0.66, 1.2, 5), coat);
    coatBody.position.y = 0.96;
    coatBody.rotation.y = Math.PI / 5;
    root.add(coatBody);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.07, 4, 6), leather);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.85;
    root.add(belt);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.29, 6, 5), skin);
    head.position.y = 1.73;
    root.add(head);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.47, 6), coat);
    hood.position.y = 1.96;
    root.add(hood);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.045, 0.035), magicEye);
    eye.position.set(0.1, 1.72, -0.285);
    root.add(eye);

    this.leftLeg = new THREE.Group();
    this.rightLeg = new THREE.Group();
    this.leftLeg.position.set(-0.18, 0.56, 0);
    this.rightLeg.position.set(0.18, 0.56, 0);
    const leftShin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.65, 0.24), leather);
    leftShin.position.y = -0.32;
    const rightShin = leftShin.clone();
    this.leftLeg.add(leftShin);
    this.rightLeg.add(rightShin);
    root.add(this.leftLeg, this.rightLeg);

    this.freeArm = new THREE.Group();
    this.freeArm.position.set(-0.48, 1.37, 0);
    const freeArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.68, 0.22), coat);
    freeArmMesh.position.y = -0.31;
    this.freeArm.add(freeArmMesh);
    root.add(this.freeArm);

    this.weaponPivot = new THREE.Group();
    this.weaponPivot.position.set(0.49, 1.38, -0.03);
    this.weaponPivot.rotation.set(-0.35, 0.14, 0.12);
    // Рука хранится отдельно: weaponPivot.clear() при смене оружия снимает всё,
    // и руку нужно вернуть на место вместе с новой моделью.
    this._swordArm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.22), coat);
    this._swordArm.position.y = -0.32;

    // Сборку самого оружия делает updateEquipmentVisuals(): она же вызывается
    // при каждой смене экипировки из инвентаря. Модели кэшируются в
    // this._weaponModels — геометрия строится один раз за игру.
    this.updateEquipmentVisuals();
    root.add(this.weaponPivot);

    const lantern = new THREE.PointLight(0x9cbf6a, 1.12, 3.8, 2);
    lantern.position.set(-0.32, 1.1, -0.2);
    root.add(lantern);
    return root;
  }

  _makeTrackedMaterial(color) {
    const material = new THREE.MeshLambertMaterial({ color, flatShading: true });
    material.userData.baseColor = material.color.clone();
    
    this.engine.applyPS1Effect(material); // ДОБАВЛЕНО: Эффект PS1 для игрока
    
    this._visualMaterials.push(material);
    return material;
  }

  _consumePressed(code) {
    if (!this.justPressed.has(code)) return false;
    this.justPressed.delete(code);
    return true;
  }

  _bindInput() {
    const canvas = this.engine.renderer.domElement;
    this._onKeyDown = (event) => {
      const code = normaliseCode(event);
      const gameKey = isGameKey(code);
      if (gameKey) event.preventDefault();
      // Открытые диалог или инвентарь забирают клавиатуру себе (UI.js).
      if (this.ui.isBlockingInput()) return;
      if (!this.keys.has(code)) this.justPressed.add(code);
      this.keys.add(code);
    };
    this._onKeyUp = (event) => {
      this.keys.delete(normaliseCode(event));
    };
    this._onCanvasPointerDown = (event) => {
      // СПРИНТ 2: ПКМ (button 2) — блок. Контекстное меню уже подавлено
      // обработчиком _onContextMenu с preventDefault.
      if (event.button === 2) {
        event.preventDefault();
        if (!this.ui.isBlockingInput() && !this.isDead) {
          this._blockHeld = true;
          // PERFECT PARRY: окно 0.25 с отсчитывается от момента НАЖАТИЯ.
          // Держать блок вечно = обычный блок; поймать удар свежим нажатием = парирование.
          this._lastBlockTime = this._combatClock;
          this.tutorialStats.block = true;
        }
        return;
      }
      if (event.button !== 0 || this.ui.isBlockingInput() || this.isDead) return;
      const wasReady = this.inputCaptured;
      const wasLocked = document.pointerLockElement === canvas;
      this.captureInput({ requestPointerLock: true });
      // Первый клик исключительно передаёт фокус Preview игре. Дальше ЛКМ
      // работает по схеме press/release: короткий клик (< 0.25 с) — лёгкая
      // атака, удержание — фаза заряда тяжёлой (см. prePhysics).
      if (wasLocked || wasReady) {
        this._lmbHeld = true;
        this._lmbDownTime = this._combatClock;
      }
    };
    this._onCanvasPointerMove = (event) => {
      // Fallback для iframe без pointer lock: держи ЛКМ и веди мышь по canvas.
      if (document.pointerLockElement === canvas || !this.inputCaptured || !event.buttons || this.ui.isBlockingInput() || this.isDead) return;
      // ШАГ 3: браузеры (особенно при захвате/потере pointer lock и на
      // высокочастотных мышах) иногда выдают movementX/Y в сотни единиц —
      // камера «срывалась» рывком. Жёсткий кламп +-40 режет выбросы, живой ввод
      // (обычно 1-30) не трогается.
      const movX = Math.max(-40, Math.min(40, event.movementX));
      const movY = Math.max(-40, Math.min(40, event.movementY));
      const sens = this.mouseSensitivity ?? 1;
      this.cameraYaw -= movX * 0.00255 * sens;
      this.cameraPitch = clamp(this.cameraPitch - movY * 0.00205 * sens, -1.2, 1.2);
      // Путь мыши для обучающей подсказки «оглядись».
      this.tutorialStats.look += (movX < 0 ? -movX : movX) + (movY < 0 ? -movY : movY);
    };
    this._onMouseMove = (event) => {
      if (document.pointerLockElement !== canvas || this.ui.isBlockingInput() || this.isDead) return;
      // Тот же жёсткий кламп (+-40) выбросов movementX/Y под pointer lock.
      const movX = Math.max(-40, Math.min(40, event.movementX));
      const movY = Math.max(-40, Math.min(40, event.movementY));
      // ФИКС: чувствительность из настроек раньше работала только БЕЗ pointer
      // lock — под захватом мыши ползунок настроек был мёртв. Теперь везде.
      const sens = this.mouseSensitivity ?? 1;
      this.cameraYaw -= movX * 0.00255 * sens;
      this.cameraPitch = clamp(this.cameraPitch - movY * 0.00205 * sens, -1.2, 1.2);
      // ФИКС ОБУЧЕНИЯ (п.4): путь мыши засчитываем и под pointer lock —
      // шаг «оглядись» раньше висел до таймаута, не видя ввода.
      this.tutorialStats.look += (movX < 0 ? -movX : movX) + (movY < 0 ? -movY : movY);
    };
    // НАКАТ «ДВА ОРУЖИЯ»: колесо мыши — смена клинков (нож ↔ особое).
    this._onWheel = () => {
      if (this.ui.isBlockingInput() || this.isDead || !this.controlsEnabled || this.cinematic) return;
      this.cycleWeapon();
    };
    this._onContextMenu = (event) => event.preventDefault();
    // Отпускание ПКМ ловим на документе: указатель может уйти с canvas
    // (или быть под pointer lock) — блок обязан сняться в любом случае.
    this._onPointerUp = (event) => {
      if (event.button === 2) {
        this._blockHeld = false;
        return;
      }
      if (event.button !== 0 || !this._lmbHeld) return;
      this._lmbHeld = false;
      if (this.ui.isBlockingInput() || this.isDead) {
        this.isChargingAttack = false;
        return;
      }
      // Отпускание после заряда — тяжёлая атака; быстрый клик — лёгкая.
      if (this.isChargingAttack) {
        this.isChargingAttack = false;
        this.attackQueued = true;
        this._queuedHeavy = true;
      } else {
        this.attackQueued = true;
        this._queuedHeavy = false;
      }
    };
    this._onPointerLockChange = () => {
      if (document.pointerLockElement === canvas) {
        this.inputCaptured = true;
        this.hasRequestedPointerLock = true;
        this.ui.setFocusGate(false);
      }
    };
    this._onCanvasFocus = () => {
      this.inputCaptured = true;
      this.ui.setFocusGate(false);
    };
    this._onBlur = () => {
      // В iframe blur может приходить при открытии панели StackBlitz. Очищаем
      // только состояния клавиш; фокусный gate вернётся при настоящем уходе.
      this.keys.clear();
      this.justPressed.clear();
      this.attackQueued = false;
      this._blockHeld = false; // залипший блок после потери фокуса — худший баг
      this._lmbHeld = false;
      this.isChargingAttack = false;
    };

    // Дублирование на canvas/document/window намеренное. В обычном браузере
    // обработчик Set подавляет дубли, а StackBlitz может доставить keydown либо
    // фокусному canvas, либо document preview, либо самому iframe-window.
    canvas.addEventListener('keydown', this._onKeyDown);
    canvas.addEventListener('keyup', this._onKeyUp);
    document.addEventListener('keydown', this._onKeyDown, true);
    document.addEventListener('keyup', this._onKeyUp, true);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    canvas.addEventListener('pointerdown', this._onCanvasPointerDown);
    document.addEventListener('pointerup', this._onPointerUp);
    canvas.addEventListener('pointermove', this._onCanvasPointerMove);
    canvas.addEventListener('focus', this._onCanvasFocus);
    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('contextmenu', this._onContextMenu);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('blur', this._onBlur);
  }
}

// -----------------------------------------------------------------------------
// БОЕВЫЕ КОНСТАНТЫ АНИМАЦИИ (модульные: ноль аллокаций в кадре)
// -----------------------------------------------------------------------------

/** Стойка покоя weaponPivot — совпадает с damp-целями idle-ветки. */
const REST_POSE = [-0.35, 0.14, 0.12];

/**
 * Ключевые позы взмахов: windup — куда отводится оружие в замахе,
 * impact — крайняя точка проноса (follow-through). Формат [x, y, z] эйлеров.
 */
const ATTACK_POSES = {
  step1: { windup: [-0.5, 1.1, 0.38], impact: [-0.78, -1.0, -0.32] },   // справа налево
  step2: { windup: [-0.5, -1.2, -0.38], impact: [-0.78, 0.92, 0.32] },  // слева направо
  step3: { windup: [-2.15, 0.0, 0.0], impact: [0.8, 0.0, 0.0] },        // рубящий сверху
  heavy: { windup: [-2.05, 0.95, 0.5], impact: [0.55, -0.9, -0.55] },   // диагональный
};

/** Массив-помойка для вырезания света/спрайтов из клона-призрака. */
const _ghostStripList = [];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeOutQuad(t) {
  return 1 - (1 - t) * (1 - t);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function normaliseCode(event) {
  if (event.code) return event.code;
  const fromKey = String(event.key ?? '').toLowerCase();
  return ({ w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', ' ': 'Space' })[fromKey] ?? fromKey;
}

function isGameKey(code) {
  return [
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'KeyR', 'KeyG', 'KeyX', 'KeyC', 'KeyT', 'Tab', 'Space',
    'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  ].includes(code);
}

function horizontalDistance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function approachAngle(current, target, maxDelta) {
  let delta = (target - current + Math.PI) % (Math.PI * 2) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + clamp(delta, -maxDelta, maxDelta);
}

function damp(current, target, lambda, delta) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * delta));
}
