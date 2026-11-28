// FILE: src/QuestSystem.js
// RPG-РАСШИРЕНИЕ: квестовая система.
//
// Квест: { id, name, giver, description, stages:[...], rewards }.
// Стадия: { id, text (журнал), objective, rewardNote } — линейная последовательность.
// Objective: { type:'kill', tag, count } | { type:'collect', res, count }
//          | { type:'talk', npc } | { type:'flag', flag } | { type:'dungeon', dungeon }
//          | { type:'none' } — финальный шаг «вернись», закрывается кодом.
//
// QuestManager — тонкий движок: стартует квесты, принимает события мира
// (notify), продвигает стадии, применяет награды через hooks из main.js.
// Состояние — ТОЛЬКО в gameState.quests (сохраняется).

export const QUESTS = {
  // === ОСНОВНАЯ ЛИНИЯ ===
  main_desire: {
    id: 'main_desire', main: true,
    name: 'Осколок Желания', giver: 'Безумный Садовник',
    description: 'Садовник говорит, что в Плачущем Лесу лежит осколок зеркала, в котором Королева прятала своё желание. Его можно отдать земле — или разбить окончательно.',
    stages: [
      { id: 'reach', text: 'Найти Святыню Желания в Плачущем Лесу.', objective: { type: 'flag', flag: 'reached_shrine_desire' } },
      { id: 'choose', text: 'Решить судьбу осколка: отдать Садовнику или разбить.', objective: { type: 'flag', flag: 'choice_desire' } },
    ],
    rewards: { reputation: { queen: 10 }, note: 'Судьба Осколка Желания решена. Это отзовётся в финале.' },
  },
  main_time: {
    id: 'main_time', main: true,
    name: 'Осколок Времени', giver: 'Старый Часовщик',
    description: 'На Кладбище Часов стоит Башня, а в ней — осколок, в котором Королева прятала своё время. Часовщик просит вернуть его добровольно. Можно и украсть.',
    stages: [
      { id: 'reach', text: 'Подняться к Святыне Времени у Башни.', objective: { type: 'flag', flag: 'reached_shrine_time' } },
      { id: 'choose', text: 'Отдать осколок Хранителям — или забрать силой.', objective: { type: 'flag', flag: 'choice_time' } },
    ],
    rewards: { resources: { gears: 2 }, note: 'Осколок Времени больше не у Королевы. И не у тебя. Или у тебя — но теперь тиканье считает тебя.' },
  },
  main_truth: {
    id: 'main_truth', main: true,
    name: 'Осколок Истины', giver: 'Шёпот мира',
    description: 'Третий осколок — Истина. Он лежит в Кристальной Пустоши и просыпается, только когда решены судьбы Желания и Времени.',
    stages: [
      { id: 'reach', text: 'Найти Святыню Истины в Кристальной Пустоши.', objective: { type: 'flag', flag: 'reached_shrine_truth' } },
      { id: 'choose', text: 'Принять истину — или отвергнуть её.', objective: { type: 'flag', flag: 'choice_truth' } },
      { id: 'finale', text: 'Спуститься в Чертог Королевы и закончить партии.', objective: { type: 'dungeon', dungeon: 4 } },
    ],
    rewards: { note: 'Ты стоишь у трона. Дальше — только она и ты.' },
  },

  // === ПОБОЧНЫЕ КВЕСТЫ ===
  whisper_below: {
    id: 'whisper_below',
    name: 'Шёпот из-под земли', giver: 'Шепчущий Камень',
    description: 'Камень говорит голосом снизу. Он просит три Слезы — в обмен обещает научить тебя слышать Королеву раньше, чем она увидит тебя.',
    stages: [
      { id: 'tears', text: 'Собрать 3 Слезы (споры Болота Забытых Снов).', objective: { type: 'collect', res: 'tear', count: 3 } },
      { id: 'return', text: 'Отнести Слёзы Шепчущему Камню.', objective: { type: 'talk', npc: 'stone' } },
    ],
    rewards: {
      reputation: { queen: 20 }, diary: 'page1', questFlag: 'whisper_learned',
      note: 'Теперь ты слышишь Королеву. Иногда она отвечает раньше. (Открыт путь к мирному финалу.)',
    },
  },
  clockmaker_apprentice: {
    id: 'clockmaker_apprentice',
    name: 'Часовщик-самоучка', giver: 'Старый Часовщик',
    description: 'Часовщик собирает механизм «который помнит лучше, чем люди». Хочет 4 Шестерни. Говорит, за это расскажет, где Королева прячет свои страницы — и отдаст одну.',
    stages: [
      { id: 'gears', text: 'Добыть 4 Шестерни (Кладбище Часов, их жители).', objective: { type: 'collect', res: 'gears', count: 4 } },
      { id: 'return', text: 'Принести шестерни Часовщику.', objective: { type: 'talk', npc: 'clockmaker' } },
    ],
    rewards: {
      reputation: { timekeepers: 15 }, diary: 'page2', questFlag: 'clockmaker_helped',
      note: '«Механизм тикает. Теперь он помнит нас обоих» — говорит Часовщик.',
    },
  },
  crimson_trail: {
    id: 'crimson_trail',
    name: 'Красный след', giver: 'Странница Мира',
    description: '«Двор прислал за мной патрули. Убей пятерых — пусть красный след оборвётся у твоих ног. Тогда отдам тебе знак, что я всё сделала праильно».',
    stages: [
      { id: 'hunt', text: 'Уничтожить 5 патрулей Красного Двора.', objective: { type: 'kill', tag: 'patrol', count: 5 } },
      { id: 'return', text: 'Вернуться к Страннице.', objective: { type: 'talk', npc: 'wanderer' } },
    ],
    rewards: {
      items: ['sign_betrayal'], reputation: { crimsonCourt: -10, queen: 10 }, questFlag: 'crimson_trail_done',
      note: 'Знак измены твой. Двор не забудет — но и не узнает.',
    },
  },
  mushroom_shaman: {
    id: 'mushroom_shaman',
    name: 'Грибной шаман', giver: 'Шепот Спор',
    description: 'Шаман говорит пузырями: «Съешь три крики моего народа — и научишься кричать так, что сжимаются даже камни». Речь о мега-грибах.',
    stages: [
      { id: 'eat', text: 'Съесть 3 мега-гриба Пустошей.', objective: { type: 'event', tag: 'mushroom', count: 3 } },
      { id: 'return', text: 'Вернуться к Шаману за «Голосом бездны».', objective: { type: 'talk', npc: 'shaman' } },
    ],
    rewards: {
      // БАГ-ФИКС №9: было +10 — единственный источник репутации Осколков,
      // а пороги механик 30/60/90 (см. REP_TIERS). Вместе с +20 за каждую
      // святыню (main.chooseShard) потолок ровно 90 — «Преданность» достижима.
      questFlag: 'voice_of_abyss', reputation: { shards: 30 },
      note: 'Заклятие «Голос бездны» изучено: [F] теперь бьёт волной по всем врагам вокруг.',
    },
  },
  stolen_time: {
    id: 'stolen_time',
    name: 'Украденное время', giver: 'Старый Часовщик',
    description: '«Колесо судьбы лежит в Усыпальнице Шестерёнок, на плече Часового Лика. Если вернёшь его — Время будет помнить тебя добром».',
    stages: [
      { id: 'dungeon', text: 'Пройти Усыпальницу Шестерёнок и одолеть Часовой Лик.', objective: { type: 'dungeon', dungeon: 1 } },
    ],
    rewards: {
      items: ['wheel_fate'], reputation: { timekeepers: 15 }, questFlag: 'wheel_returned',
      note: 'Колесо судьбы твоё. Атаки стали на шаг раньше мира.',
    },
  },
  last_hatter: {
    id: 'last_hatter',
    name: 'Последний Шляпник', giver: 'Бродячий Шляпник (ночью)',
    description: 'Ночной торговец говорит, что последний свободный Шляпник заперт вовсе не в клетке, а в долгу. Выкупи долг — и он покажет тайный ход в Чертог Королевы.',
    stages: [
      { id: 'buy', text: 'Выкупить долг Шляпника (у ночного торговца, за шестерни).', objective: { type: 'flag', flag: 'bought_debt' } },
    ],
    rewards: {
      reputation: { hatters: 15 }, questFlag: 'secret_passage',
      note: 'Тайный ход открыт: Чертог Королевы отмечен на карте [M].',
    },
  },
  blood_garden: {
    id: 'blood_garden',
    name: 'Кровавый Сад', giver: 'Безумный Садовник',
    description: '«Мои розы пьют только её. Принеси 5 капель Крови — и посмотришь, что цветёт из чужой боли».',
    stages: [
      { id: 'blood', text: 'Собрать 5 Крови (патрули, клетки, подношения).', objective: { type: 'collect', res: 'blood', count: 5 } },
      { id: 'return', text: 'Полить розы Садовника.', objective: { type: 'talk', npc: 'gardener' } },
    ],
    rewards: {
      items: ['blood_wine'], reputation: { queen: 10 }, questFlag: 'garden_watered',
      note: 'Розы распустились алым. Садовник плачет и улыбается одной мордой.',
    },
  },
  queen_memory: {
    id: 'queen_memory',
    name: 'Память Королевы', giver: 'Дневник',
    description: 'Семь страниц дневника разбросаны по Пустошам: квесты, сундуки, подземелья, торговцы. Собери всё — и Королева не сможет солгать тебе в финале.',
    stages: [
      { id: 'pages', text: 'Собрать 7 страниц Дневника Королевы [J].', objective: { type: 'pages', count: 7 } },
    ],
    rewards: {
      reputation: { queen: 15 }, questFlag    : 'diary_complete',
      note: 'Дневник собран. В финальном разговоре тебе будет что показать ей в лицо.',
    },
  },
  free_prisoner: {
    id: 'free_prisoner',
    name: 'Все только гости', giver: 'Королевский Гонец',
    description: '«Её Величество велела передать: гость может уйти, только если докажет, что он здесь жил. Зачисти два глубоких места — и дверь найдёт тебя сама».',
    stages: [
      { id: 'dungeons', text: 'Зачистить любые 2 подземелья.', objective: { type: 'dungeons', count: 2 } },
    ],
    rewards: {
      diary: 'page6', reputation: { queen: 10 }, questFlag: 'guest_proven',
      note: 'Гонец раскланивается. Страница шестая пахнет табаком для кальяна из чьей-то чужой головы.',
    },
  },
};

// -----------------------------------------------------------------------------
// МЕНЕДЖЕР
// -----------------------------------------------------------------------------

export class QuestManager {
  /**
   * @param {GameState} gameState
   * @param {object} hooks — { toast(text,type), applyRewards(quest), onChanged() }
   */
  constructor(gameState, hooks = {}) {
    this.gs = gameState;
    this.hooks = hooks;
  }

  isActive(id) {
    const q = this.gs.quests[id];
    return !!q && !q.done;
  }

  isDone(id) {
    return this.gs.quests[id]?.done === true;
  }

  stageIndex(id) {
    return this.gs.quests[id]?.stage ?? -1;
  }

  /** Текущая стадия квеста (дефиниция) или null. */
  currentStage(id) {
    const def = QUESTS[id];
    const state = this.gs.quests[id];
    if (!def || !state || state.done) return null;
    return def.stages[state.stage] ?? null;
  }

  /** Старт квеста. Тихий режим — без тоста (для автостартующих мейн-квестов). */
  start(id, { silent = false } = {}) {
    const def = QUESTS[id];
    if (!def || this.gs.quests[id]) return false;
    this.gs.quests[id] = { stage: 0, progress: 0, done: false };
    if (!silent) this.hooks.toast?.(`Новый квест: «${def.name}». [J] — журнал.`, 'arcane');
    this.hooks.onChanged?.();
    this._checkStage(id); // флаговые цели могут быть уже выполнены
    return true;
  }

  /**
   * Главный вход событий мира.
   * notify('kill', { tag:'patrol' }) | notify('collect', { res:'tear' })
   * notify('talk', { npc:'stone' }) | notify('event', { tag:'mushroom' })
   * notify('dungeon', { id:1 }) | notify('flag', { flag:'choice_desire' })
   */
  notify(type, payload = {}) {
    let changed = false;
    for (const id of Object.keys(this.gs.quests)) {
      const state = this.gs.quests[id];
      if (!state || state.done) continue;
      const stage = QUESTS[id]?.stages[state.stage];
      const objective = stage?.objective;
      if (!objective) continue;

      if (objective.type === 'kill' && type === 'kill' && payload.tag === objective.tag) {
        state.progress += 1;
        changed = true;
        if (state.progress >= objective.count) this._advanceStage(id);
        else this.hooks.toast?.(`${QUESTS[id].name}: ${state.progress}/${objective.count}.`, 'arcane');
      } else if (objective.type === 'talk' && type === 'talk' && payload.npc === objective.npc) {
        this._advanceStage(id);
        changed = true;
      } else if (objective.type === 'event' && type === 'event' && payload.tag === objective.tag) {
        state.progress += 1;
        changed = true;
        if (state.progress >= objective.count) this._advanceStage(id);
        else this.hooks.toast?.(`${QUESTS[id].name}: ${state.progress}/${objective.count}.`, 'arcane');
      } else if (objective.type === 'dungeon' && type === 'dungeon' && payload.id === objective.dungeon) {
        this._advanceStage(id);
        changed = true;
      } else if (objective.type === 'flag' && type === 'flag' && payload.flag === objective.flag) {
        this._advanceStage(id);
        changed = true;
      } else if ((objective.type === 'collect' && type === 'collect')
        || (objective.type === 'pages' && type === 'pages')
        // БАГ-ФИКС №13: мира никогда не зовёт notify('dungeon count', …) — реальный
        // сигнал зачистки логова это notify('dungeon', { id }). Ветка была мёртвой,
        // и free_prisoner продвигался только через poll() с секундной задержкой.
        || (objective.type === 'dungeons' && (type === 'dungeon count' || type === 'dungeon'))) {
        // Переопрос ничего не стоит — делаем его ниже общим циклом.
        this._checkStage(id);
        changed = true;
      }
    }
    if (changed) this.hooks.onChanged?.();
  }

  /**
   * Периодический переопрос количественных целей (collect/pages/dungeons) —
   * вызывается раз в 1-2 секунды из main.js. Дешёвый, идемпотентный.
   */
  poll() {
    let changed = false;
    for (const id of Object.keys(this.gs.quests)) {
      const state = this.gs.quests[id];
      if (!state || state.done) continue;
      if (this._checkStage(id)) changed = true;
    }
    return changed;
  }

  /** Проверить ТЕКУЩУЮ стадию квеста на выполнение и продвинуть при успехе. */
  _checkStage(id) {
    const def = QUESTS[id];
    const state = this.gs.quests[id];
    if (!def || !state || state.done) return false;
    const stage = def.stages[state.stage];
    const objective = stage?.objective;
    if (!objective) return false;

    if (objective.type === 'collect') {
      const current = this.gs.resources[objective.res] ?? 0;
      if (state.progress !== Math.min(current, objective.count)) {
        state.progress = Math.min(current, objective.count);
      }
      if (current >= objective.count) { this._advanceStage(id); return true; }
      return false;
    }
    if (objective.type === 'pages') {
      if (this.gs.diaryPages.length >= objective.count) { this._advanceStage(id); return true; }
      return false;
    }
    if (objective.type === 'dungeons') {
      const cleared = Object.keys(this.gs.dungeonsCleared).length;
      if (cleared >= objective.count) { this._advanceStage(id); return true; }
      return false;
    }
    if (objective.type === 'flag') {
      if (this.gs.flags[objective.flag] || this.gs.questFlags[objective.flag]) {
        this._advanceStage(id);
        return true;
      }
      return false;
    }
    return false;
  }

  /** Продвинуть квест на следующую стадию; финишировать, если стадий не осталось. */
  _advanceStage(id) {
    const def = QUESTS[id];
    const state = this.gs.quests[id];
    if (!def || !state || state.done) return;

    state.stage += 1;
    state.progress = 0;

    if (state.stage >= def.stages.length) {
      state.done = true;
      this.gs.questFlags[`${id}_done`] = true;
      if (def.rewards?.questFlag) this.gs.questFlags[def.rewards.questFlag] = true;
      this.hooks.toast?.(`Квест завершён: «${def.name}».`, 'arcane');
      this.hooks.onQuestComplete?.(def); // СПРИНТ «ЗВУК»: стингер завершения
      this.hooks.applyRewards?.(def);
      if (def.rewards?.note) this.hooks.toast?.(def.rewards.note, 'arcane');
    } else {
      const next = def.stages[state.stage];
      this.hooks.toast?.(`${def.name}: ${next.text}`, 'arcane');
    }
    this.hooks.onChanged?.();
  }

  /** Данные для журнала: активные + завершённые, красиво разложенные. */
  getJournalData() {
    const active = [];
    const done = [];
    for (const id of Object.keys(QUESTS)) {
      const state = this.gs.quests[id];
      if (!state) continue;
      const def = QUESTS[id];
      const entry = {
        id,
        name: def.name,
        main: !!def.main,
        giver: def.giver,
        description: def.description,
        currentText: state.done ? 'Завершён.' : (def.stages[state.stage]?.text ?? '...'),
        progress: state.progress,
        objective: state.done ? null : def.stages[state.stage]?.objective ?? null,
        done: state.done,
      };
      (state.done ? done : active).push(entry);
    }
    return { active, done };
  }
}
