// FILE: src/Crafting.js
// RPG-РАСШИРЕНИЕ: крафт и алхимия.
//
// Три станции: Кузница (оружие/броня), Алхимический стол (зелья/едa),
// Часовой механизм (механическая эзотерика). + псевдо-станция «Алтарь»
// (подношения Королеве — тот же UI, но не крафт).
//
// Рецепт: { id, station, name, desc, cost, result, once }.
// result: { item } — в инвентарь ИЛИ { resources } — просто ресурсы.
// once: true — создаётся единожды (сохраняется в gs.crafted).

export const STATIONS = {
  forge: { name: 'Кузница Зеркал', verb: 'ВЫКОВАТЬ' },
  alchemy: { name: 'Алхимический стол', verb: 'СМЕШАТЬ' },
  clockwork: { name: 'Часовой механизм', verb: 'СОБРАТЬ' },
  altar: { name: 'Алтарь Пустой Королевы', verb: 'ПРИНЕСТИ В ЖЕРТВУ' },
};

export const RECIPES = [
  // --- КУЗНИЦА ---
  {
    id: 'blood_saber', station: 'forge',
    name: 'Кровавый клинок',
    desc: 'Урон 22. Пьёт чужую плоть: 15% урона возвращается тебе здоровьем.',
    cost: { blood: 3, gears: 2 }, result: { item: 'blood_saber' }, once: true,
  },
  {
    id: 'chrono_edge', station: 'forge',
    name: 'Часовой клинок',
    desc: 'Урон 16. Тикает в такт ударам: атаки на 15% быстрее.',
    cost: { gears: 4, crystals: 2 }, result: { item: 'chrono_edge' }, once: true,
  },
  {
    id: 'crimson_greataxe', station: 'forge',
    name: 'Багровый палач',
    desc: 'Урон 30. Тяжёлая атака ×3, но стоит +10 выносливости.',
    cost: { blood: 5, heart: 1 }, result: { item: 'crimson_greataxe' }, once: true,
  },
  {
    id: 'gear_plate', station: 'forge',
    name: 'Панцирь Шестерёнок',
    desc: 'Броня: входящий урон −35%. Внутри скребётся что-то стеклянное.',
    cost: { gears: 5, ash: 2 }, result: { item: 'gear_plate' }, once: true,
  },

  // --- АЛХИМИЯ ---
  {
    id: 'blood_wine', station: 'alchemy',
    name: 'Кровавое вино',
    desc: 'Восстанавливает 35 Плоти. Кислое. Мстительное.',
    cost: { blood: 2 }, result: { item: 'blood_wine' },
  },
  {
    id: 'tear_solution', station: 'alchemy',
    name: 'Раствор слёз',
    desc: 'Восстанавливает 40 Рассудка. Пить до рассвета.',
    cost: { tear: 2 }, result: { item: 'tear_solution' },
  },
  {
    id: 'dream_bread', station: 'alchemy',
    name: 'Хлеб снов',
    desc: 'Еда и сон одновременно: голод −50, усталость −30.',
    cost: { tear: 1, blood: 1 }, result: { item: 'dream_bread' },
  },
  {
    id: 'ash_flask', station: 'alchemy',
    name: 'Пепельная склянка',
    desc: 'Метательная: взрыв бьёт всех врагов в 6 м на 40 урона.',
    cost: { ash: 2, crystals: 1 }, result: { item: 'ash_flask' },
  },
  {
    id: 'swamp_cloak', station: 'alchemy',
    name: 'Плащ из спор',
    desc: 'Броня: входящий урон −15%, враги замечают тебя позже.',
    cost: { tear: 3, ash: 2 }, result: { item: 'swamp_cloak' }, once: true,
  },

  // --- ЧАСОВОЙ МЕХАНИЗМ ---
  {
    id: 'memory_shard_craft', station: 'clockwork',
    name: 'Осколок Памяти',
    desc: 'Собрать из лишних шестерёнок и кристалла то, что хранит вспоминание.',
    cost: { gears: 3, crystals: 1 }, result: { resources: { shards: 1 } },
  },
  {
    id: 'gear_to_crystal', station: 'clockwork',
    name: 'Перегон Шестерёнок',
    desc: 'Слышишь визг? Так время превращается в камни.',
    cost: { gears: 2 }, result: { resources: { crystals: 1 } },
  },
  {
    id: 'blood_to_ash', station: 'clockwork',
    name: 'Зола из плоти',
    desc: 'Механизм выпаривает кровь до прилипчивого пепла.',
    cost: { blood: 2 }, result: { resources: { ash: 1 } },
  },
];

// Подношения Алтарю (не настоящие рецепты: мгновенные эффекты, кулдаун 45 с).
export const ALTAR_OFFERINGS = [
  {
    id: 'offer_blood', station: 'altar',
    name: 'Жертва Крови',
    desc: 'Отдать 2 Крови. Королева слышит: репутация +4.',
    cost: { blood: 2 },
  },
  {
    id: 'offer_tear', station: 'altar',
    name: 'Жертва Слёз',
    desc: 'Отдать 2 Слезы. Королева склоняется ближе: репутация +6.',
    cost: { tear: 2 },
  },
];

export function formatCost(cost, resourceNames) {
  return Object.entries(cost)
    .map(([id, amount]) => `${amount} ${resourceNames[id] ?? id}`)
    .join(', ');
}
