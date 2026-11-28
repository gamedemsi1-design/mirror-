// FILE: src/Locale.js
// НАКАТ «ДВА ЯЗЫКА» (пожелание п.14): лёгкий словарный i18n-слой ОБОЛОЧКИ.
//
// Что переведено: каркас игры — меню, пауза, настройки, HUD-панели, трекер,
// подсказки обучения, экран смерти/концовки — всё, что игрок читает каждую
// секунду. Литература (диалоги NPC, святыни, записки, квесты) остаётся на
// русском авторском языке и вынесена в дорожную карту перевода.
//
// API три простых функции:
//   setLang('ru'|'en') — переключить и запомнить;
//   getLang()          — текущий язык ('ru' по умолчанию);
//   t(key)             — строка текущего языка (fallback: ru, затем сам key).

const STORE_KEY = 'mirror_prison_lang';

const STRINGS = {
  // --- ГЛАВНОЕ МЕНЮ ---
  menu_sub: {
    ru: 'Здесь всё решает Двор, и даже туман имеет репутацию.',
    en: 'Here the Court rules everything — even the fog has a reputation.',
  },
  menu_hint: {
    ru: 'Пролог начнётся сам. Его можно пропустить. [ESC] — пауза уже в игре.',
    en: 'The prologue starts on its own and can be skipped. [ESC] — pause in-game.',
  },
  menu_continue: { ru: 'ПРОДОЛЖИТЬ', en: 'CONTINUE' },
  menu_new: { ru: 'НОВАЯ ИГРА', en: 'NEW GAME' },
  menu_ngplus: { ru: 'НОВЫЙ КРУГ ЗА СТЕКЛОМ', en: 'NEW CYCLE BEYOND THE GLASS' },
  menu_settings: { ru: 'НАСТРОЙКИ', en: 'SETTINGS' },
  menu_legacy: { ru: 'ЗАЛ ЭХА', en: 'HALL OF ECHOES' },

  // --- ПАУЗА ---
  pause_title: { ru: 'ВРЕМЯ ОСТАНОВЛЕНО', en: 'TIME STOPPED' },
  pause_sub: { ru: 'Осколок слушает, как тикает застывший воздух.', en: 'The shard listens to the ticking of frozen air.' },
  pause_resume: { ru: 'ПРОДОЛЖИТЬ', en: 'RESUME' },
  pause_settings: { ru: 'НАСТРОЙКИ', en: 'SETTINGS' },
  pause_menu: { ru: 'В ГЛАВНОЕ МЕНЮ', en: 'MAIN MENU' },
  pause_quit: { ru: 'ВЫЙТИ ИЗ ИГРЫ', en: 'QUIT GAME' },
  pause_back: { ru: '[P] — ВЕРНУТЬ ВРЕМЯ', en: '[P] — RESUME TIME' },

  // --- НАСТРОЙКИ ---
  set_title: { ru: 'НАСТРОЙКИ', en: 'SETTINGS' },
  set_volume: { ru: 'Громкость', en: 'Volume' },
  set_sens: { ru: 'Чувствительность мыши', en: 'Mouse sensitivity' },
  set_quality: { ru: 'Качество картинки', en: 'Visual quality' },
  set_quality_low: { ru: 'Эконом (без SSAO/Bloom)', en: 'Economy (no SSAO/Bloom)' },
  set_quality_medium: { ru: 'Стандарт', en: 'Standard' },
  set_quality_high: { ru: 'Сочное (дороже)', en: 'Lush (pricier)' },
  set_crt: { ru: 'Эффект «старое стекло» (фишай+сканлайны)', en: 'Old-glass effect (fisheye + scanlines)' },
  set_lang: { ru: 'Язык / Language', en: 'Language / Язык' },
  set_controls: { ru: 'УПРАВЛЕНИЕ (справка)', en: 'CONTROLS (reference)' },
  set_done: { ru: 'ГОТОВО', en: 'DONE' },
  set_difficulty: { ru: 'Сложность Зазеркалья', en: 'Wastes difficulty' },
  set_difficulty_easy: { ru: 'Терпимое (мягче: −25% урона, −20% голода)', en: 'Merciful (−25% damage, −20% hunger)' },
  set_difficulty_normal: { ru: 'Обычное', en: 'Standard' },
  set_difficulty_ruthless: { ru: 'Безжалостное (+30% урона, +30% голода, Кролик нетерпелив)', en: 'Ruthless (+30% damage, +30% hunger, impatient Rabbit)' },

  // --- П.8: ЗЕРКАЛА-ПАМЯТИ / П.9: ЗАЛ ЭХА ---
  pause_export: { ru: 'ЭКСПОРТ ЗАБЕГА', en: 'EXPORT RUN' },
  pause_import: { ru: 'ИМПОРТ ЗАБЕГА', en: 'IMPORT RUN' },
  share_export_title: { ru: 'ЭКСПОРТ ЗАБЕГА', en: 'EXPORT RUN' },
  share_import_title: { ru: 'ИМПОРТ ЗАБЕГА', en: 'IMPORT RUN' },
  share_hint: { ru: 'Строка — это весь твой забег. Скопируй её и сохрани: стекло помнит текст.', en: 'This string IS your whole run. Copy and keep it: glass remembers text.' },
  share_copy: { ru: 'СКОПИРОВАТЬ', en: 'COPY' },
  share_apply: { ru: 'ЗАГРУЗИТЬ ИЗ СТРОКИ', en: 'LOAD FROM STRING' },
  legacy_title: { ru: 'ЗАЛ ЭХА', en: 'HALL OF ECHOES' },
  legacy_sub: { ru: 'Стекло помнит все круги: сталь, талисманы, финалы, встреченные морды.', en: 'Glass remembers every cycle: steel, talismans, endings, met faces.' },
  legacy_cycles: { ru: 'Кругов «За Стеклом»:', en: 'Cycles beyond the Glass:' },
  legacy_weapons: { ru: 'Сталь:', en: 'Steel:' },
  legacy_artifacts: { ru: 'Талисманы:', en: 'Talismans:' },
  legacy_endings: { ru: 'Финалы:', en: 'Endings:' },
  legacy_bestiary: { ru: 'Бестиарий:', en: 'Bestiary:' },
  legacy_close: { ru: 'ЗАКРЫТЬ', en: 'CLOSE' },

  // --- HUD ---
  hud_health: { ru: 'ПЛОТЬ', en: 'FLESH' },
  hud_stamina: { ru: 'ВЫНОСЛИВОСТЬ', en: 'STAMINA' },
  hud_damage: { ru: 'СИЛА КЛИНКА', en: 'BLADE MIGHT' },
  hud_weapon: { ru: 'В РУКАХ', en: 'IN HAND' },
  hud_hunger: { ru: 'ГОЛОД', en: 'HUNGER' },
  hud_fatigue: { ru: 'УСТАЛОСТЬ', en: 'FATIGUE' },
  hud_sanity: { ru: 'РАССУДОК', en: 'SANITY' },
  hud_time: { ru: 'ВРЕМЯ', en: 'TIME' },

  // --- ТРЕКЕР / ЭКРАНЫ ---
  tracker_crown: { ru: 'ЗАДАЧА', en: 'QUEST' },
  target_lock: { ru: 'ЦЕЛЬ ЗАПЕРТА', en: 'TARGET LOCKED' },
  journal_head: { ru: 'ЖУРНАЛ ОСКОЛКА', en: 'SHARD JOURNAL' },
  journal_tab_quests: { ru: 'ЗАДАЧИ', en: 'QUESTS' },
  journal_tab_diary: { ru: 'ДНЕВНИК КОРОЛЕВЫ', en: 'QUEEN’S DIARY' },
  character_head: { ru: 'ПЕРСОНАЖ', en: 'CHARACTER' },
  tracker_note: { ru: '[J] — журнал · [N] — бестиарий', en: '[J] — journal · [N] — bestiary' },
  bestiary_title: { ru: 'БЕСТИАРИЙ', en: 'BESTIARY' },
  bestiary_sub: { ru: 'С кем мы воюем — записи встреченного.', en: 'What we fight — records of the encountered.' },
  notes_close: { ru: 'УБРАТЬ [ESC]', en: 'PUT AWAY [ESC]' },
  ending_crown: { ru: 'ФИНАЛ', en: 'THE END' },
  ending_continue: { ru: 'ПРОДОЛЖИТЬ БРОДИТЬ', en: 'KEEP WANDERING' },
  ending_restart: { ru: 'НАЧАТЬ ЗАНОВО', en: 'START OVER' },

  // --- ОБУЧЕНИЕ (цепочка подсказок пролога) ---
  tut_move: { ru: 'Шагни в неизвестность — <b>[W] [A] [S] [D]</b>', en: 'Step into the unknown — <b>[W] [A] [S] [D]</b>' },
  tut_look: { ru: 'Оглядись — <b>мышь</b> ведёт взгляд', en: 'Look around — the <b>mouse</b> leads the gaze' },
  tut_sprint: { ru: 'Беги — держи <b>[SHIFT]</b>, пока есть выносливость', en: 'Run — hold <b>[SHIFT]</b> while stamina lasts' },
  tut_jump: { ru: 'Прыгни — <b>[SPACE]</b>. Карты-мосты держат прыжок', en: 'Jump — <b>[SPACE]</b>. Card bridges hold the leap' },
  tut_block: { ru: 'Прикройся — <b>[ПКМ]</b> блок; вовремя нажатый блок — парирование', en: 'Guard up — <b>[RMB]</b> blocks; a well-timed block is a parry' },
  tut_spell: { ru: 'Выкрикни сгусток — <b>[F]</b>. Рассудок — топливо', en: 'Cry a thought out — <b>[F]</b>. Sanity is the fuel' },
  tut_talk: { ru: 'Поговори с Чеширским Скелетом — подойди и <b>[E]</b>', en: 'Talk to the Cheshire Skeleton — come close and press <b>[E]</b>' },
  tut_done: { ru: 'Обучение окончено. Клавиши — в настройках ([P] → настройки).', en: 'Tutorial complete. Keys are in settings ([P] → settings).' },

  // --- ПРОЧЕЕ КАРКАСНОЕ ---
  death_title: { ru: 'ТЫ УМИРАЕШЬ', en: 'YOU ARE DYING' },
  wake_toast: { ru: 'Расколотый мир смотрит в ответ. [TAB] — запереть врага.', en: 'The broken world stares back. [TAB] — lock onto a foe.' },
};

let current = 'ru';
try {
  const saved = localStorage.getItem(STORE_KEY);
  if (saved === 'ru' || saved === 'en') current = saved;
} catch { /* приватный режим — живём на дефолте */ }

export function getLang() {
  return current;
}

export function setLang(lang) {
  if (lang !== 'ru' && lang !== 'en') return;
  current = lang;
  try { localStorage.setItem(STORE_KEY, lang); } catch { /* некуда писать */ }
}

/** Перевод ключа. Отсутствие ключа/языка — мягкий откат на ru → key. */
export function t(key) {
  const row = STRINGS[key];
  if (!row) return key;
  return row[current] ?? row.ru ?? key;
}

/** Весь словарь (UI применяет его проходом по DOM). */
export { STRINGS };
