// FILE: src/Skills.js
// RPG-РАСШИРЕНИЕ: дерево навыков (3 ветки по 5 рангов) и модификаторы.
//
// Навык = ранг ветки (0..5), цепочка: нельзя взять ранг N без N-1.
// Стоимость ранга: 1 Осколок Памяти + требование к ведущему стату.
// Все эффекты сводятся в ЕДИНЫЙ объект модификаторов через computeModifiers —
// Player читает только его, не расползаясь по 15 местам.

export const SKILL_BRANCHES = {
  blade: {
    name: 'Мечник',
    stat: 'strength',
    statName: 'Сила',
    color: '#ff7380',
    nodes: [
      { name: 'Кромка', desc: '+15% к урону клинка.' },
      { name: 'Второе дыхание', desc: 'Окно комбо увеличено на 0.5 с.' },
      { name: 'Отражение', desc: 'Идеальное парирование наносит врагу 16 урона.' },
      { name: 'Расщепитель', desc: 'Тяжёлая атака стоит 30 выносливости вместо 40.' },
      { name: 'Мастер клинка', desc: '+30% к урону клинка. Финишер бьёт вдвое сильнее.' },
    ],
  },
  mage: {
    name: 'Маг',
    stat: 'intelligence',
    statName: 'Интеллект',
    color: '#b26bff',
    nodes: [
      { name: 'Фокус', desc: '+30% к урону сгустка мысли.' },
      { name: 'Щит Разума', desc: 'Пассивный щит: каждые 35 с поглощает один удар (до 40).' },
      { name: 'Сдвиг', desc: 'Рывок становится коротким телепортом на 7 м с i-frames.' },
      { name: 'Перегрузка', desc: 'Кулдаун сгустка мысли −45%.' },
      { name: 'Архимаг', desc: '+60% к урону сгустка; сжатие врагов длится на 6 с дольше.' },
    ],
  },
  rogue: {
    name: 'Ловкач',
    stat: 'agility',
    statName: 'Ловкость',
    color: '#a7ee82',
    nodes: [
      { name: 'Точность', desc: '+8% к шансу крита.' },
      { name: 'Прыгун', desc: 'Рывок дешевле (18) и дольше защищает (+0.1 с i-frames).' },
      { name: 'Тень', desc: 'Активка [X]: невидимость для врагов на 3 с.' },
      { name: 'Хищник', desc: 'Удар в спину врага: ×1.5 урона.' },
      { name: 'Уклонение', desc: 'i-frames рывка — 0.45 с, стоимость рывка — 15.' },
    ],
  },
};

export const STAT_NAMES = {
  strength: 'Сила',
  agility: 'Ловкость',
  endurance: 'Выносливость',
  sanity: 'Рассудок',
  willpower: 'Воля',
  intelligence: 'Интеллект',
};

export const STAT_DESCRIPTIONS = {
  strength: 'Урон оружия: +6% за пункт сверх 10.',
  agility: 'Скорость атаки, шанс крита, подвижность.',
  endurance: 'Максимум выносливости: +8 за пункт сверх 10.',
  sanity: 'Максимум рассудка: +8 за пункт сверх 10.',
  willpower: 'Потери рассудка −4% за пункт. Устойчивость.',
  intelligence: 'Урон магии: +10% за пункт сверх 10.',
};

/** Требуемый ведущий стат для ранга (10 + rank*2). */
export function statRequirement(rank) {
  return 10 + rank * 2;
}

/** Можно ли изучить следующий ранг ветки. Возвращает { ok, reason }. */
export function canLearnNext(gameState, branchId) {
  const branch = SKILL_BRANCHES[branchId];
  if (!branch) return { ok: false, reason: 'Нет такой ветки.' };
  const current = gameState.skills[branchId] ?? 0;
  if (current >= 5) return { ok: false, reason: 'Ветка выучена целиком.' };
  const next = current + 1;
  const req = statRequirement(next);
  const stat = gameState.stats[branch.stat] ?? 10;
  if (stat < req) return { ok: false, reason: `Нужна ${branch.statName} ${req} (сейчас ${stat}).` };
  if ((gameState.resources.shards ?? 0) < 1) return { ok: false, reason: 'Нужен Осколок Памяти.' };
  return { ok: true, next };
}

/**
 * ЕДИНАЯ ТОЧКА всех модификаторов персонажа.
 * Player вызывает её при любом изменении (стат/навык/предмет/выбор осколка)
 * и кладёт результат в this.mods. Никакой магии «на лету» в боевом коде.
 *
 * @param {GameState} gs
 * @param {string[]} inventory — инвентарь игрока (артефакты влияют пассивно)
 */
export function computeModifiers(gs, inventory = []) {
  const s = gs.stats;
  const over = (v) => Math.max(0, (v ?? 10) - 10); // пункты сверх базовой десятки
  const has = (item) => inventory.includes(item);

  const mods = {
    // Ближний бой
    meleeDamageMult: 1 + over(s.strength) * 0.06,
    critChance: 0.15 + over(s.agility) * 0.01,
    attackCooldownMult: Math.max(0.6, 1 - over(s.agility) * 0.025),
    comboWindow: 1.0,
    parryDamage: 0,
    heavyCost: 40,
    heavyDamageMult: 2.5,
    finisherMult: 1.5,
    backstabMult: 1,

    // Выносливость/рывок
    maxStamina: 100 + over(s.endurance) * 8,
    maxSanity: 100 + over(s.sanity) * 8,
    moveSpeedMult: 1 + Math.min(0.12, over(s.agility) * 0.01),
    dashCost: 25,
    staminaRegenMult: 1,
    dashIframes: 0.25,
    dashDuration: 0.25,

    // Магия
    spellDamageMult: 1 + over(s.intelligence) * 0.1,
    spellCooldownMult: 1,
    shrinkDuration: 12,
    artCooldownMult: 1, // П.6/NG+: перезарядка приёма оружия [C]

    hasMindShield: false,
    hasBlink: false,
    hasStealth: false,

    // Устойчивость
    sanityLossMult: Math.max(0.6, 1 - over(s.willpower) * 0.04),
    damageOwnedMult: 1,
    hpRegen: 0,

    // Флаги активок
    bleedOnHit: false,
    // БАГ-ФИКС №8: поле stealLife было мёртвым (никто его ни поднимал, ни
    // читал — вампиризм Кровавого клинка живёт отдельным правилом в Player).
    // Удалено, чтобы не путать будущих читателей API модификаторов.
  };

  // --- НАВЫКИ: МЕЧНИК ---
  const blade = gs.skills.blade ?? 0;
  if (blade >= 1) mods.meleeDamageMult *= 1.15;
  if (blade >= 2) mods.comboWindow += 0.5;
  if (blade >= 3) mods.parryDamage = 16;
  if (blade >= 4) mods.heavyCost = 30;
  if (blade >= 5) { mods.meleeDamageMult *= 1.3; mods.finisherMult = 2.0; }

  // --- НАВЫКИ: МАГ ---
  const mage = gs.skills.mage ?? 0;
  if (mage >= 1) mods.spellDamageMult *= 1.3;
  if (mage >= 2) mods.hasMindShield = true;
  if (mage >= 3) mods.hasBlink = true;
  if (mage >= 4) mods.spellCooldownMult *= 0.55;
  if (mage >= 5) { mods.spellDamageMult *= 1.6; mods.shrinkDuration += 6; }

  // --- НАВЫКИ: ЛОВКАЧ ---
  const rogue = gs.skills.rogue ?? 0;
  if (rogue >= 1) mods.critChance += 0.08;
  if (rogue >= 2) { mods.dashCost = 18; mods.dashIframes += 0.1; mods.dashDuration += 0.05; }
  if (rogue >= 3) mods.hasStealth = true;
  if (rogue >= 4) mods.backstabMult = 1.5;
  if (rogue >= 5) { mods.dashIframes = 0.45; mods.dashCost = 15; mods.dashDuration = 0.3; }

  // --- АРТЕФАКТЫ (пассивки предметов в инвентаре) ---
  if (has('wheel_fate')) mods.attackCooldownMult *= 0.88;               // Колесо судьбы
  if (has('sign_betrayal')) mods.critChance += 0.2;                     // Знак измены
  if (has('ash_crown')) mods.maxStamina += 25;                          // Корона пепла
  if (has('truth_prism')) mods.spellDamageMult *= 1.25;                 // Призма истины
  if (has('heart_bog')) mods.hpRegen += 1.0;                            // Сердце Топи
  if (has('echo_seal')) mods.dashCost = Math.max(10, mods.dashCost - 8); // Печать Эха (п.9)
  if (has('hare_foot')) mods.staminaRegenMult *= 1.2;                    // Лапка вечного опоздания (п.12)
  if (has('champion_token')) mods.meleeDamageMult *= 1.12;               // Жетон Чемпиона (п.8 арены)
  // NG+: дары Кругов (перебаланс: каждый круг везёт свой артефакт).
  if (has('mirror_seed')) mods.meleeDamageMult *= 1.1;                   // Зерно Зеркала (круг 1+)
  if (has('still_minute')) mods.artCooldownMult *= 0.7;                  // Остановленная Минута (круг 2+)
  if (has('guest_heart')) mods.maxSanity += 30;                          // Сердце Гостья (круг 3+)

  // --- ВЫБОРЫ ОСКОЛКОВ (главный квест) ---
  if (gs.shardChoices.desire === 'given') mods.hpRegen += 1.5;          // дар «Рост»
  if (gs.shardChoices.desire === 'broken') mods.bleedOnHit = true;      // «Кровавый яд»
  if (gs.shardChoices.time === 'stolen') mods.attackCooldownMult *= 0.85;
  if (gs.shardChoices.truth === 'accepted') mods.maxSanity += 50;
  if (gs.shardChoices.truth === 'rejected') mods.damageOwnedMult *= 1.3;

  // Клинки со своими свойствами
  if (has('chrono_edge')) mods.attackCooldownMult *= 0.85;

  return mods;
}
