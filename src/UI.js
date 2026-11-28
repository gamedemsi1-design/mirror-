// FILE: src/UI.js
// DOM-слой намеренно отделён от Three.js: диалог остаётся обычным HTML/CSS,
// поэтому он читаем даже поверх грубого низкоразрешённого canvas.
//
// RPG-РАСШИРЕНИЕ: журнал квестов [J] (квесты + Дневник Королевы), экран
// персонажа [K] (статы/навыки/репутация/достижения), карта мира [M]
// (биомы + туман войны + POI), экран крафта (станции/алтарь), экраны
// концовок, HUD выживания (голод/усталость/часы/погода), сохранения в паузе.
// Все экраны централизованно блокируют ввод через isBlockingInput().

import { ITEMS } from './Player.js';
import {
  FACTIONS, REP_TIERS, ACHIEVEMENTS, DIARY_PAGES,
} from './GameState.js';
import { SKILL_BRANCHES, STAT_NAMES, STAT_DESCRIPTIONS, statRequirement, canLearnNext } from './Skills.js';
import { RECIPES, ALTAR_OFFERINGS, STATIONS, formatCost } from './Crafting.js';
import { RESOURCE_NAMES } from './World.js';
import { t } from './Locale.js';

export class UI {
  constructor() {
    this.healthText = document.querySelector('#health-text');
    this.healthFill = document.querySelector('#health-fill');
    // СПРИНТ 2: элементы шкалы Выносливости.
    this.staminaText = document.querySelector('#stamina-text');
    this.staminaFill = document.querySelector('#stamina-fill');
    this.staminaBar = document.querySelector('.bar--stamina');
    this._lastStaminaPercent = -1;
    this.damageText = document.querySelector('#damage-text');
    this._lastDamage = -1;
    // П.7: строка «В РУКАХ» — имя текущего оружия рядом с силой клинка.
    this.weaponName = document.querySelector('#weapon-name');
    this._lastWeaponName = '';
    this.targetPanel = document.querySelector('#target-panel');
    this.targetName = document.querySelector('#target-name');
    this.targetHealthFill = document.querySelector('#target-health-fill');
    this.targetHealthText = document.querySelector('#target-health-text');
    this.prompt = document.querySelector('#interaction-prompt');
    this.statusLog = document.querySelector('#status-log');
    this.crosshair = document.querySelector('#crosshair');
    this.focusGate = document.querySelector('#focus-gate');
    this.dialogue = document.querySelector('#dialogue');
    this.dialogueSpeaker = document.querySelector('#dialogue-speaker');
    this.dialogueText = document.querySelector('#dialogue-text');
    this.dialogueOptions = document.querySelector('#dialogue-options');
    this.deathScreen = document.querySelector('#death-screen');

    // --- RPG HUD: выживание/часы/осколки ---
    this.hungerFill = document.querySelector('#hunger-fill');
    this.fatigueFill = document.querySelector('#fatigue-fill');
    this.hungerValue = document.querySelector('#hunger-value');
    this.fatigueValue = document.querySelector('#fatigue-value');
    this.clockText = document.querySelector('#clock-text');
    this.weatherText = document.querySelector('#weather-text');
    this.biomeText = document.querySelector('#biome-text');
    this.shardsCount = document.querySelector('#shards-count');
    this._lastHunger = -1;
    this._lastFatigue = -1;
    this._lastClock = '';
    this._lastShards = -1;

    // --- СПРИНТ 4: МИНИКАРТА ---
    this.minimap = document.querySelector('#minimap');
    this._labelCache = new Map(); // текст POI → {sharp, blurred} offscreen-канвасы (legacy, не используется)
    // БАГ-ФИКС №23: вместо текста-подписей на радаре — ИКОНКИ-глифы по типам.
    this._poiIcons = new Map();   // тип POI → готовый 16x16 канвас со значком
    this._minimapPois = [];       // переиспользуемый список ближайших POI кадра
    this.minimapContext = this.minimap ? this.minimap.getContext('2d') : null;
    this.minimapRadiusMeters = 180; // радар видит острова целиком (~200 м)

    // === OFFSCREEN-КЭШ ТОПОГРАФИИ ===
    // Невидимый канвас 240x240 (1 px = 2.5 м => зона 600x600 м вокруг точки
    // кэширования). Дорогое сканирование шума выполняется РАЗ на ~100 м пути,
    // updateMinimap каждый кадр лишь блитит готовую картинку одним drawImage.
    this.mapCacheCanvas = document.createElement('canvas');
    this.mapCacheCanvas.width = 240;
    this.mapCacheCanvas.height = 240;
    this.mapCacheCtx = this.mapCacheCanvas.getContext('2d');
    this.cacheCenter = { x: Infinity, z: Infinity }; // Infinity => первый кадр строит кэш
    // ImageData создаётся ОДИН раз (230 КБ) и переиспользуется: попиксельная
    // запись в Uint8ClampedArray на порядок быстрее 57 600 fillRect'ов со
    // строковым fillStyle — и не создаёт ни одного объекта при перерисовке.
    this._mapCacheImage = this.mapCacheCtx ? this.mapCacheCtx.createImageData(240, 240) : null;
    // Пиксель-арт обязан оставаться пиксель-артом после масштабирования 150/144.
    if (this.minimapContext) this.minimapContext.imageSmoothingEnabled = false;

    // --- СПРИНТ 4: ПАУЗА ---
    this.pauseScreen = document.querySelector('#pause-screen');
    this.pauseResumeButton = document.querySelector('#pause-resume');
    this.onPauseResume = null;
    this.pauseResumeButton?.addEventListener('click', () => this.onPauseResume?.());
    // RPG: сохранения в паузе.
    this.pauseSaveSlots = document.querySelector('#pause-save-slots');
    this.onSaveSlot = null;
    this.onLoadSlot = null;

    // --- ИНВЕНТАРЬ ---
    this.inventoryScreen = document.querySelector('#inventory-screen');
    this.inventoryList = document.querySelector('#inventory-list');
    this.inventoryResources = document.querySelector('#inventory-resources');
    this.slotWeapon = document.querySelector('#slot-weapon');
    this.slotArmor = document.querySelector('#slot-armor');
    this.isInventoryOpen = false;
    this.inventoryPlayer = null;     // ссылка на Player, ставится bindInventory()
    this.onInventoryOpened = null;   // main.js: отнять управление, отпустить мышь
    this.onInventoryClosed = null;   // main.js: вернуть управление и pointer lock
    this.onEquipRequested = null;    // main.js: player.equipItem(itemId)
    this.onUseRequested = null;      // main.js: player.useItem(itemId) — расходники

    this.isDialogueOpen = false;
    this.activeNpc = null;
    this.activeNodeId = 'start';
    this._visibleChoices = [];       // RPG: отфильтрованные по when() варианты
    this.onDialogueOpened = null;
    this.onDialogueClosed = null;
    this.onFocusRequested = null;
    // П.9: ПИШУЩАЯ МАШИНКА ДИАЛОГОВ. Текст появляется побуквенно, каждая
    // вторая «звучащая» буква воспроизводит блип (звук внедряет main через
    // dialogueBlip). Высота голоса зависит от имени собеседника.
    this._typeTimer = null;
    this._typeFull = '';
    this._typeIndex = 0;
    this._typePitch = 1;
    this._blipCounter = 0;
    // БАГ-ФИКС №10: клик по кнопке ответа во время печати срабатывал ДВАЖДЫ
    // за одно нажатие: pointerdown допечатывал текст, а click тут же выбирал
    // ответ вслепую. Клик, который допечатал текст, выбором не считается.
    this._swallowChoiceUntil = 0;
    this.dialogueBlip = null;
    this.dialogue?.addEventListener('pointerdown', () => {
      if (this._completeTypewriter()) this._swallowChoiceUntil = performance.now() + 150;
    });

    // --- RPG ЭКРАНЫ ---
    this.journalScreen = document.querySelector('#journal-screen');
    this.journalQuests = document.querySelector('#journal-quests');
    this.journalDiary = document.querySelector('#journal-diary');
    this.journalTabQuestsButton = document.querySelector('#journal-tab-quests');
    this.journalTabDiaryButton = document.querySelector('#journal-tab-diary');
    this.isJournalOpen = false;
    this._journalTab = 'quests';

    this.characterScreen = document.querySelector('#character-screen');
    this.characterContent = document.querySelector('#character-content');
    this.isCharacterOpen = false;

    this.worldmapScreen = document.querySelector('#worldmap-screen');
    this.worldmapCanvas = document.querySelector('#worldmap-canvas');
    this.worldmapCtx = this.worldmapCanvas ? this.worldmapCanvas.getContext('2d') : null;
    this.worldmapLegend = document.querySelector('.worldmap__legend');
    this.isMapOpen = false;
    this._worldmapBase = null;       // offscreen: биомы (строится один раз)
    this._worldmapBaseCtx = null;
    // КАРТА v2 (пожелания): панорамируемый центр (мировые метры), драг-состояние,
    // мягкий туман войны отдельным канвасом (пересборка лишь при росте visited).
    this._mapCenter = { x: 0, z: 0 };
    this._mapDrag = null;            // {x, z, moved} пока зажата кнопка мыши
    this._mapJustDragged = false;    // гасит click после отпускания драга
    this._fogCanvas = null;
    this._fogCtx = null;
    this._fogCount = -1;             // сколько visited-чанков учтено в тумане
    this._worldmapBuilt = false;

    this.craftingScreen = document.querySelector('#crafting-screen');
    this.craftingTitle = document.querySelector('#crafting-title');
    this.craftingList = document.querySelector('#crafting-list');
    this.craftingResources = document.querySelector('#crafting-resources');
    this.isCraftingOpen = false;
    this.activeStationId = null;

    this.endingScreen = document.querySelector('#ending-screen');
    this.endingTitle = document.querySelector('#ending-title');
    this.endingText = document.querySelector('#ending-text');
    this.endingStats = document.querySelector('#ending-stats');
    this.isEndingOpen = false;
    this.onEndingContinue = null;
    this.onEndingRestart = null;

    this.restOverlay = document.querySelector('#rest-overlay');
    this.restLabel = document.querySelector('#rest-label');

    // --- НАКАТ «ОЖИВШЕГО МИРА»: оболочка (меню/настройки), катсцены, помощь ---
    this.menuScreen = document.querySelector('#menu-screen');
    this.menuContinue = document.querySelector('#menu-continue');
    this.menuNew = document.querySelector('#menu-new');
    this.menuSettings = document.querySelector('#menu-settings');
    this.menuNgplus = document.querySelector('#menu-ngplus'); // п.1: новый круг
    this.settingsModal = document.querySelector('#settings-modal');
    this.settingsClose = document.querySelector('#settings-close');
    this.setVolume = document.querySelector('#set-volume');
    this.setSens = document.querySelector('#set-sens');
    this.setQuality = document.querySelector('#set-quality');
    this.setCrt = document.querySelector('#set-crt');
    this.setLang = document.querySelector('#set-lang'); // п.14: язык оболочки
    this.setDifficulty = document.querySelector('#set-difficulty'); // п.10: сложность
    // П.9: Зал Эха (меню) — сквозная галерея кругов.
    this.legacyModal = document.querySelector('#legacy-modal');
    this.legacyClose = document.querySelector('#legacy-close');
    this.legacyCycles = document.querySelector('#legacy-cycles');
    this.legacyWeapons = document.querySelector('#legacy-weapons');
    this.legacyArtifacts = document.querySelector('#legacy-artifacts');
    this.legacyEndings = document.querySelector('#legacy-endings');
    this.legacyBestiaryList = document.querySelector('#legacy-bestiary');
    this.isLegacyOpen = false;
    // П.8: Зеркала-памяти — экспорт/импорт строкой (пауза).
    this.shareModal = document.querySelector('#share-modal');
    this.shareTitle = document.querySelector('#share-title');
    this.shareText = document.querySelector('#share-text');
    this.shareCopy = document.querySelector('#share-copy');
    this.shareApply = document.querySelector('#share-apply');
    this.shareClose = document.querySelector('#share-close');
    this.isShareOpen = false;
    this.cinematicOverlay = document.querySelector('#cinematic');
    this.cinematicText = document.querySelector('#cinematic-text');
    this.cinematicSkip = document.querySelector('#cinematic-skip');
    this.fadeOverlay = document.querySelector('#fade-overlay');
    this.hintBar = document.querySelector('#hint-bar');
    // П.10: виньетка низкой плоти — красное дыхание по краям кадра.
    this.lowHpVignette = document.querySelector('#lowhp-vignette');
    this._lastVignette = -1;
    this.tracker = document.querySelector('#quest-tracker');
    this.trackerTitle = document.querySelector('#tracker-title');
    this.trackerText = document.querySelector('#tracker-text');
    this.trackerDist = document.querySelector('#tracker-dist');
    this.notesReader = document.querySelector('#notes-reader');
    this.notesTitle = document.querySelector('#notes-title');
    this.notesBody = document.querySelector('#notes-body');
    this.notesFoot = document.querySelector('#notes-foot');
    this.notesClose = document.querySelector('#notes-close');
    this.bestiaryScreen = document.querySelector('#bestiary-screen');
    this.bestiaryList = document.querySelector('#bestiary-list');
    this.bestiaryClose = document.querySelector('#bestiary-close');
    this.controlsCard = document.querySelector('#controls-card');

    this.isMenuOpen = false;      // главное меню (старт игры)
    this.isSettingsOpen = false;  // настройки (из меню и из паузы)
    this.isCinematic = false;     // катсцена: пролог/реплей
    this.isNotesOpen = false;     // читалка записок
    this.isBestiaryOpen = false;  // бестиарий
    this._settingsReturn = null;  // 'menu' | 'pause' — куда вернуться из настроек
    this.onNewGame = null;
    this.onContinue = null;
    this.onSettingsChange = null; // main применяет: volume/sens/quality/crt
    this._cinematicTimer = null;
    this._cinematicAbort = null;

    this.game = null; // bindGame(): { gs, quests, player, chunkManager }

    // RPG: единые колбэки для новых экранов (как onInventoryOpened/Closed).
    this.onOverlayOpened = null;
    this.onOverlayClosed = null;
    this.onStatUpgrade = null;   // main.js: потратить осколок на стат
    this.onSkillLearn = null;    // main.js: изучить ранг ветки
    this.onCraft = null;         // main.js: craft(recipeOrOffering)

    this._onKeyDown = this._onKeyDown.bind(this);
    this.focusGate.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.onFocusRequested?.();
    });
    window.addEventListener('keydown', this._onKeyDown);

    // Кнопки закрытия новых экранов (мышь, без клавиатуры).
    for (const [id, closer] of [
      ['#journal-close', () => this.closeJournal()],
      ['#character-close', () => this.closeCharacter()],
      ['#worldmap-close', () => this.closeWorldmap()],
      ['#crafting-close', () => this.closeCrafting()],
      ['#ending-continue', () => this.onEndingContinue?.()],
      ['#ending-restart', () => this.onEndingRestart?.()],
    ]) {
      document.querySelector(id)?.addEventListener('click', closer);
    }
    this.journalTabQuestsButton?.addEventListener('click', () => { this._journalTab = 'quests'; this.renderJournal(); });
    this.journalTabDiaryButton?.addEventListener('click', () => { this._journalTab = 'diary'; this.renderJournal(); });
  }

  /**
   * Привязка RPG-состояния: экраны читают gs/quests/RECIPES напрямую,
   * а действия уходят в main.js через колбэки (UI не знает игровой логики).
   */
  bindGame({ player, gs, quests, chunkManager, onOverlayOpened, onOverlayClosed,
    onStatUpgrade, onSkillLearn, onCraft, onSaveSlot, onLoadSlot,
    onEndingContinue, onEndingRestart, ...extra } = {}) {
    // extra (getRumor/getPins/onMapClicked/getNemesisMark) тоже кладём в game —
    // раньше они беззвучно терялись при пересборке объекта.
    this.game = { player, gs, quests, chunkManager, ...extra };
    this.onOverlayOpened = onOverlayOpened ?? null;
    this.onOverlayClosed = onOverlayClosed ?? null;
    this.onStatUpgrade = onStatUpgrade ?? null;
    this.onSkillLearn = onSkillLearn ?? null;
    this.onCraft = onCraft ?? null;
    this.onSaveSlot = onSaveSlot ?? null;
    this.onLoadSlot = onLoadSlot ?? null;
    this.onEndingContinue = onEndingContinue ?? null;
    this.onEndingRestart = onEndingRestart ?? null;
  }

  /** ЛЮБОЙ экран забрал ввод: Player прекращает читать клавиши/мышь. */
  isBlockingInput() {
    return this.isDialogueOpen || this.isInventoryOpen || this.isJournalOpen
      || this.isCharacterOpen || this.isMapOpen || this.isCraftingOpen || this.isEndingOpen
      || this.isMenuOpen || this.isSettingsOpen || this.isCinematic
      || this.isNotesOpen || this.isBestiaryOpen || this.isLegacyOpen || this.isShareOpen;
  }

  /** Единый помощник открытия/закрытия RPG-экранов (управление через main). */
  _openOverlay(which, element) {
    // Межэкранные переходы: новый экран закрывает старые игровые окна.
    this.closeInventory();
    this.closeJournal(true);
    this.closeCharacter(true);
    this.closeWorldmap(true);
    this.closeCrafting(true);
    this[which] = true;
    this.setFocusGate(false);
    element.classList.remove('is-hidden');
    this.setPrompt('');
    this.onOverlayOpened?.();
  }

  _closeOverlay(which, element, silent = false) {
    if (!this[which]) return;
    this[which] = false;
    element.classList.add('is-hidden');
    if (!silent) this.onOverlayClosed?.();
  }

  /**
   * Подключение инвентаря к игроку. Вызывается один раз из main.js.
   * UI не знает о Cannon/Three: он читает player.inventory/equipped* и
   * дёргает callbacks, вся игровая логика остаётся снаружи.
   */
  bindInventory(player, { onOpen, onClose, onEquip, onUse } = {}) {
    this.inventoryPlayer = player;
    this.onInventoryOpened = onOpen ?? null;
    this.onInventoryClosed = onClose ?? null;
    this.onEquipRequested = onEquip ?? null;
    this.onUseRequested = onUse ?? null;
  }

  toggleInventory() {
    if (this.isInventoryOpen) this.closeInventory();
    else this.openInventory();
  }

  openInventory() {
    // Диалог важнее карманов; из мёртвого тела карманы тоже не достать.
    if (this.isInventoryOpen || this.isDialogueOpen || !this.inventoryPlayer) return;
    if (this.inventoryPlayer.isDead) return;
    this.isInventoryOpen = true;
    this.setFocusGate(false);
    this.inventoryScreen.classList.remove('is-hidden');
    this.renderInventory(this.inventoryPlayer);
    this.setPrompt('');
    this.onInventoryOpened?.();
  }

  closeInventory() {
    if (!this.isInventoryOpen) return;
    this.isInventoryOpen = false;
    this.inventoryScreen.classList.add('is-hidden');
    this.inventoryList.replaceChildren();
    this.onInventoryClosed?.();
  }

  /**
   * Перерисовка инвентаря. DOM пересобирается ТОЛЬКО при открытии окна и после
   * экипировки — в игровом кадре этот метод не вызывается, GC не страдает.
   * RPG: расходники получают кнопку ИСПОЛЬЗОВАТЬ, артефакты — пометку
   * «пассивно», внизу — панель ресурсов мира.
   */
  renderInventory(player) {
    if (!player) return;
    this.slotWeapon.textContent = ITEMS[player.equippedWeapon]?.name ?? '—';
    this.slotArmor.textContent = ITEMS[player.equippedArmor]?.name ?? '—';

    this.inventoryList.replaceChildren();
    for (const itemId of player.inventory) {
      const def = ITEMS[itemId];
      if (!def) continue;
      const isEquipped = player.equippedWeapon === itemId || player.equippedArmor === itemId;

      const row = document.createElement('div');
      row.className = `inventory__item${isEquipped ? ' inventory__item--equipped' : ''}`;

      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'inventory__item-name';
      const kindLabel = {
        weapon: `оружие • урон ${def.damage ?? 18}`,
        armor: 'одежда',
        consumable: 'расходник',
        artifact: 'артефакт • пассивно',
      }[def.slot] ?? def.slot;
      name.textContent = `${def.name} — ${kindLabel}`;
      const description = document.createElement('div');
      description.className = 'inventory__item-desc';
      description.textContent = def.description;
      info.append(name, description);
      if (def.curse) {
        const curse = document.createElement('div');
        curse.className = 'inventory__item-curse';
        curse.textContent = `☠ ${def.curse}`;
        info.appendChild(curse);
      }

      if (def.slot === 'consumable') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'inventory__equip-btn';
        button.textContent = 'ИСПОЛЬЗОВАТЬ';
        button.addEventListener('click', () => {
          this.onUseRequested?.(itemId);
          this.renderInventory(player);
        });
        row.append(info, button);
      } else if (def.slot === 'artifact') {
        const badge = document.createElement('span');
        badge.className = 'inventory__artifact-badge';
        badge.textContent = 'ДЕЙСТВУЕТ';
        row.append(info, badge);
      } else {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'inventory__equip-btn';
        button.textContent = isEquipped ? 'НАДЕТО' : 'ЭКИПИРОВАТЬ';
        button.disabled = isEquipped;
        button.addEventListener('click', () => {
          this.onEquipRequested?.(itemId);
          this.renderInventory(player); // мгновенно обновить слоты и кнопки
        });
        row.append(info, button);
      }

      this.inventoryList.appendChild(row);
    }

    // Ресурсы мира (кровь/кристаллы/пепел/сердце/слёзы/шестерни/осколки).
    if (this.inventoryResources && this.game?.gs) {
      const gs = this.game.gs;
      const parts = Object.keys(RESOURCE_NAMES)
        .filter((id) => (gs.resources[id] ?? 0) > 0)
        .map((id) => `${RESOURCE_NAMES[id]}: ${gs.resources[id]}`);
      this.inventoryResources.textContent = parts.length > 0
        ? `ПРИПАСЫ: ${parts.join('  •  ')}`
        : 'ПРИПАСОВ НЕТ — мир щедр к внимательным';
    }
  }

  setDialogueCallbacks({ onOpen, onClose } = {}) {
    this.onDialogueOpened = onOpen ?? null;
    this.onDialogueClosed = onClose ?? null;
  }

  setFocusCallback(callback) {
    this.onFocusRequested = callback;
  }

  setFocusGate(visible) {
    this.focusGate.classList.toggle('is-hidden', !visible);
  }

  update(player, gs = null) {
    const healthRatio = clamp(player.health / player.maxHealth, 0, 1);
    this.healthFill.style.width = `${Math.round(healthRatio * 100)}%`;
    this.healthText.textContent = `${Math.ceil(player.health)} / ${player.maxHealth}`;

    // П.10: виньетка низкой плоти — под 32% HP кадр «кровоточит» по краям.
    // DOM трогаем только при заметной смене (как прочие шкалы выше).
    if (this.lowHpVignette) {
      const low = player.isDead ? 0 : clamp((0.32 - healthRatio) / 0.32, 0, 1);
      if (Math.abs(low - this._lastVignette) > 0.02) {
        this._lastVignette = low;
        this.lowHpVignette.style.opacity = low.toFixed(2);
      }
    }

    // СПРИНТ 2: шкала Выносливости. Ширина пишется только при изменении
    // процента — DOM не трогается каждый кадр во время плавной регенерации.
    const staminaPercent = Math.round(clamp(player.stamina / player.maxStamina, 0, 1) * 100);
    if (staminaPercent !== this._lastStaminaPercent) {
      this._lastStaminaPercent = staminaPercent;
      this.staminaFill.style.width = `${staminaPercent}%`;
      this.staminaText.textContent = `${Math.ceil(player.stamina)}`;
    }
    // Красное мигание, когда игрок пытался действовать без выносливости.
    this.staminaBar.classList.toggle('is-exhausted', player.staminaExhaustedFlash > 0);

    // RPG: сила клинка читается из модификаторов (оружие+статы+осколки).
    if (this.damageText && player.meleeDamage !== this._lastDamage) {
      this._lastDamage = player.meleeDamage;
      this.damageText.textContent = `${player.meleeDamage}`;
    }
    // П.7: имя оружия в руках — обновляется при смене по колесу мыши.
    if (this.weaponName) {
      const weaponName = ITEMS[player.equippedWeapon]?.name ?? player.equippedWeapon;
      if (weaponName !== this._lastWeaponName) {
        this._lastWeaponName = weaponName;
        this.weaponName.textContent = weaponName;
      }
    }

    const target = player.target;
    if (target?.isAlive) {
      const targetRatio = clamp(target.health / target.maxHealth, 0, 1);
      this.targetPanel.classList.remove('is-hidden');
      this.targetName.textContent = target.name.toUpperCase();
      this.targetHealthFill.style.width = `${Math.round(targetRatio * 100)}%`;
      const shrinkText = target.shrinkRemaining > 0 ? '  •  МАЛ' : '';
      this.targetHealthText.textContent = `${Math.ceil(target.health)} / ${target.maxHealth}${shrinkText}`;
      this.crosshair.classList.add('is-locked');
    } else {
      this.targetPanel.classList.add('is-hidden');
      this.crosshair.classList.remove('is-locked');
    }

    // RPG HUD: голод/усталость/осколки — только при смене значений.
    if (gs) {
      const hunger = Math.round(gs.hunger);
      if (hunger !== this._lastHunger) {
        this._lastHunger = hunger;
        if (this.hungerFill) this.hungerFill.style.width = `${clamp(hunger, 0, 100)}%`;
        if (this.hungerValue) this.hungerValue.textContent = `${hunger}`;
      }
      const fatigue = Math.round(gs.fatigue);
      if (fatigue !== this._lastFatigue) {
        this._lastFatigue = fatigue;
        if (this.fatigueFill) this.fatigueFill.style.width = `${clamp(fatigue, 0, 100)}%`;
        if (this.fatigueValue) this.fatigueValue.textContent = `${fatigue}`;
      }
      if (gs.resources.shards !== this._lastShards) {
        this._lastShards = gs.resources.shards;
        if (this.shardsCount) this.shardsCount.textContent = `${gs.resources.shards}`;
      }
    }
  }

  /** HUD часов/погоды/биома — main зовёт раз в секунду (строки сравниваются). */
  updateClock(gs, biomeName) {
    const hours = Math.floor(gs.timeOfDay);
    const minutes = Math.floor((gs.timeOfDay - hours) * 60);
    const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    if (clock !== this._lastClock) {
      this._lastClock = clock;
      if (this.clockText) {
        const phase = hours >= 6 && hours < 20 ? '☀' : '☾';
        this.clockText.textContent = `${phase} ${clock}`;
      }
    }
    if (this.weatherText) {
      const label = { clear: 'ясно', rain: 'дождь', fog: 'туман', storm: 'гроза' }[gs.weather] ?? gs.weather;
      const glyph = { clear: '·', rain: '☂', fog: '≋', storm: '⚡' }[gs.weather] ?? '';
      this.weatherText.textContent = `${glyph} ${label}`;
    }
    if (this.biomeText) this.biomeText.textContent = biomeName;
  }

  /** СПРИНТ 4: колбэк кнопки «ПРОДОЛЖИТЬ» (main.js снимает паузу). */
  bindPause(onResume) {
    this.onPauseResume = onResume ?? null;
  }

  setPauseVisible(visible) {
    this.pauseScreen?.classList.toggle('is-hidden', !visible);
  }

  /** RPG: панель сохранений внутри паузы (перестройка по открытию меню). */
  renderSaveSlots(saves) {
    if (!this.pauseSaveSlots) return;
    this.pauseSaveSlots.replaceChildren();

    const saveRow = document.createElement('div');
    saveRow.className = 'pause-screen__slots-row';
    for (const slot of [1, 2, 3]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pause-screen__small-btn';
      button.textContent = `СОХРАНИТЬ ${slot}`;
      button.addEventListener('click', () => this.onSaveSlot?.(slot));
      saveRow.appendChild(button);
    }
    this.pauseSaveSlots.appendChild(saveRow);

    const loadRow = document.createElement('div');
    loadRow.className = 'pause-screen__slots-row';
    let anyLoad = false;
    for (const entry of saves) {
      if (!entry.exists) continue;
      anyLoad = true;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pause-screen__small-btn';
      const when = new Date(entry.savedAt);
      const stamp = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
      const mins = Math.floor(entry.playTime / 60);
      button.textContent = entry.slot === 'auto'
        ? `АВТО (${mins} мин, ${stamp})`
        : `ЗАГРУЗИТЬ ${entry.slot} (${mins} мин, ${stamp})`;
      button.addEventListener('click', () => this.onLoadSlot?.(entry.slot));
      loadRow.appendChild(button);
    }
    if (anyLoad) this.pauseSaveSlots.appendChild(loadRow);
  }

  // ---------------------------------------------------------------------------
  // RPG: ЖУРНАЛ [J] (квесты + дневник)
  // ---------------------------------------------------------------------------

  toggleJournal() {
    if (this.isJournalOpen) this.closeJournal();
    else this.openJournal();
  }

  openJournal() {
    if (this.isJournalOpen || this.isDialogueOpen || !this.game) return;
    if (this.game.player?.isDead) return;
    this._openOverlay('isJournalOpen', this.journalScreen);
    this.renderJournal();
  }

  closeJournal(silent = false) {
    this._closeOverlay('isJournalOpen', this.journalScreen, silent);
  }

  renderJournal() {
    const { quests, gs } = this.game ?? {};
    if (!quests || !gs) return;
    this.journalTabQuestsButton?.classList.toggle('is-active', this._journalTab === 'quests');
    this.journalTabDiaryButton?.classList.toggle('is-active', this._journalTab === 'diary');
    if (this.journalQuests) this.journalQuests.classList.toggle('is-hidden', this._journalTab !== 'quests');
    if (this.journalDiary) this.journalDiary.classList.toggle('is-hidden', this._journalTab !== 'diary');

    if (this._journalTab === 'quests' && this.journalQuests) {
      const { active, done } = quests.getJournalData();
      this.journalQuests.replaceChildren();
      if (active.length === 0 && done.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'journal__empty';
        empty.textContent = 'Записей нет. Мир любит расспросы — [E] у говорящих.';
        this.journalQuests.appendChild(empty);
      }
      for (const entry of [...active, ...done]) {
        const card = document.createElement('article');
        card.className = `journal__quest${entry.done ? ' journal__quest--done' : ''}${entry.main ? ' journal__quest--main' : ''}`;
        const title = document.createElement('h3');
        title.textContent = `${entry.main ? '◆ ' : ''}${entry.name}`;
        const giver = document.createElement('div');
        giver.className = 'journal__giver';
        giver.textContent = `Даёт: ${entry.giver}`;
        const desc = document.createElement('p');
        desc.textContent = entry.description;
        const stage = document.createElement('p');
        stage.className = 'journal__stage';
        stage.textContent = entry.done ? '✓ Завершён.' : `→ ${entry.currentText}`;
        card.append(title, giver, desc, stage);
        this.journalQuests.appendChild(card);
      }
    }

    if (this._journalTab === 'diary' && this.journalDiary) {
      this.journalDiary.replaceChildren();
      const head = document.createElement('p');
      head.className = 'journal__diary-head';
      head.textContent = `Собрано страниц: ${gs.diaryPages.length} / 7`;
      this.journalDiary.appendChild(head);
      for (const pageId of Object.keys(DIARY_PAGES)) {
        const page = DIARY_PAGES[pageId];
        const has = gs.diaryPages.includes(pageId);
        const card = document.createElement('article');
        card.className = `journal__page${has ? '' : ' journal__page--missing'}`;
        const title = document.createElement('h3');
        title.textContent = page.name;
        const text = document.createElement('p');
        text.textContent = has ? page.text : '— страница ещё скрыта от тебя —';
        card.append(title, text);
        this.journalDiary.appendChild(card);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // RPG: ПЕРСОНАЖ [K] (статы/навыки/репутация/достижения)
  // ---------------------------------------------------------------------------

  toggleCharacter() {
    if (this.isCharacterOpen) this.closeCharacter();
    else this.openCharacter();
  }

  openCharacter() {
    if (this.isCharacterOpen || this.isDialogueOpen || !this.game) return;
    if (this.game.player?.isDead) return;
    this._openOverlay('isCharacterOpen', this.characterScreen);
    this.renderCharacter();
  }

  closeCharacter(silent = false) {
    this._closeOverlay('isCharacterOpen', this.characterScreen, silent);
  }

  renderCharacter() {
    const { gs, player } = this.game ?? {};
    if (!gs || !player || !this.characterContent) return;
    const root = this.characterContent;
    root.replaceChildren();

    // --- СТАТЫ ---
    const statsBlock = document.createElement('section');
    statsBlock.className = 'character__block';
    const statsTitle = document.createElement('h3');
    statsTitle.textContent = `ХАРАКТЕРИСТИКИ   •   Осколков Памяти: ${gs.resources.shards}`;
    statsBlock.appendChild(statsTitle);
    for (const statId of Object.keys(STAT_NAMES)) {
      const row = document.createElement('div');
      row.className = 'character__stat';
      const label = document.createElement('div');
      label.className = 'character__stat-label';
      label.innerHTML = `<strong>${STAT_NAMES[statId]}: ${gs.stats[statId]}</strong><small>${STAT_DESCRIPTIONS[statId]}</small>`;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'character__plus';
      button.textContent = '+1';
      button.disabled = (gs.resources.shards ?? 0) < 1;
      button.title = 'Потратить 1 Осколок Памяти';
      button.addEventListener('click', () => this.onStatUpgrade?.(statId));
      row.append(label, button);
      statsBlock.appendChild(row);
    }
    root.appendChild(statsBlock);

    // --- НАВЫКИ ---
    const skillsBlock = document.createElement('section');
    skillsBlock.className = 'character__block';
    const skillsTitle = document.createElement('h3');
    skillsTitle.textContent = 'ВЕТКИ НАВЫКОВ (цепочка 1→5, цена: 1 Осколок Памяти)';
    skillsBlock.appendChild(skillsTitle);
    for (const branchId of Object.keys(SKILL_BRANCHES)) {
      const branch = SKILL_BRANCHES[branchId];
      const rank = gs.skills[branchId] ?? 0;
      const card = document.createElement('div');
      card.className = 'character__branch';
      card.style.setProperty('--branch-color', branch.color);
      const head = document.createElement('div');
      head.className = 'character__branch-head';
      head.textContent = `${branch.name} — ранг ${rank}/5 (ведущий стат: ${branch.statName})`;
      card.appendChild(head);
      branch.nodes.forEach((node, index) => {
        const nodeRow = document.createElement('div');
        nodeRow.className = `character__node${index < rank ? ' character__node--learned' : ''}`;
        nodeRow.innerHTML = `<strong>${index + 1}. ${node.name}</strong> <small>${node.desc}</small>`;
        card.appendChild(nodeRow);
      });
      const learn = document.createElement('button');
      learn.type = 'button';
      learn.className = 'character__learn';
      const verdict = canLearnNext(gs, branchId);
      if (rank >= 5) {
        learn.textContent = 'ВЕТКА ПРОЙДЕНА';
        learn.disabled = true;
      } else {
        learn.textContent = verdict.ok
          ? `ИЗУЧИТЬ «${branch.nodes[rank].name}» (${statRequirement(rank + 1)} ${branch.statName} ✓)`
          : verdict.reason;
        learn.disabled = !verdict.ok;
        learn.addEventListener('click', () => this.onSkillLearn?.(branchId));
      }
      card.appendChild(learn);
      skillsBlock.appendChild(card);
    }
    root.appendChild(skillsBlock);

    // --- РЕПУТАЦИЯ ФРАКЦИЙ ---
    const repBlock = document.createElement('section');
    repBlock.className = 'character__block';
    const repTitle = document.createElement('h3');
    repTitle.textContent = 'РЕПУТАЦИЯ ФРАКЦИЙ (бонусы на 30 / 60 / 90)';
    repBlock.appendChild(repTitle);
    for (const factionId of Object.keys(FACTIONS)) {
      const faction = FACTIONS[factionId];
      const value = Math.round(gs.reputation[factionId] ?? 0);
      const tier = REP_TIERS.findLast((t) => value >= t.value) ?? null;
      const row = document.createElement('div');
      row.className = 'character__rep';
      const label = document.createElement('div');
      label.className = 'character__rep-label';
      label.innerHTML = `<strong style="color:${faction.color}">${faction.name}: ${value}</strong>`
        + (tier ? `<small>${tier.label}: ${tier.boons[factionId] ?? ''}</small>` : '<small>Равнодушие: бонусов нет.</small>');
      const bar = document.createElement('div');
      bar.className = 'character__rep-bar';
      const fill = document.createElement('div');
      fill.style.width = `${clamp(value, 0, 100)}%`;
      fill.style.background = faction.color;
      bar.appendChild(fill);
      row.append(label, bar);
      repBlock.appendChild(row);
    }
    root.appendChild(repBlock);

    // --- ДОСТИЖЕНИЯ ---
    const achBlock = document.createElement('section');
    achBlock.className = 'character__block';
    const achTitle = document.createElement('h3');
    const earned = Object.keys(gs.achievements).length;
    achTitle.textContent = `ДОСТИЖЕНИЯ: ${earned} / ${Object.keys(ACHIEVEMENTS).length}`;
    achBlock.appendChild(achTitle);
    const grid = document.createElement('div');
    grid.className = 'character__achievements';
    for (const achId of Object.keys(ACHIEVEMENTS)) {
      const ach = ACHIEVEMENTS[achId];
      const got = gs.achievements[achId] !== undefined;
      const badge = document.createElement('div');
      badge.className = `character__achievement${got ? ' character__achievement--earned' : ''}`;
      badge.title = ach.desc;
      badge.innerHTML = `<strong>${got ? '★' : '☆'} ${ach.name}</strong><small>${ach.desc}</small>`;
      grid.appendChild(badge);
    }
    achBlock.appendChild(grid);
    root.appendChild(achBlock);
  }

  // ---------------------------------------------------------------------------
  // RPG: КАРТА МИРА [M]
  // ---------------------------------------------------------------------------

  toggleWorldmap() {
    if (this.isMapOpen) this.closeWorldmap();
    else this.openWorldmap();
  }

  openWorldmap() {
    if (this.isMapOpen || this.isDialogueOpen || !this.game) return;
    if (this.game.player?.isDead) return;
    this._openOverlay('isMapOpen', this.worldmapScreen);
    // БАГ-ФИКС №34: гасим угловой радар — его значки при панораме карты стоят
    // на месте (радар ведь привязан к игроку), и читалось это как десинхрон
    // слоёв большой карты. Класс снимается в closeWorldmap / _closeOverlay.
    document.body.classList.add('is-map-open');
    this._buildWorldmapBase();
    // Каждое открытие: свежий обзор вокруг игрока, драг-остатки потушены.
    this._mapZoom = 1;
    this._mapDrag = null;
    const body = this.game.player?.body;
    if (body) {
      this._mapCenter.x = body.position.x;
      this._mapCenter.z = body.position.z;
    }
    this.renderWorldmap();
  }

  closeWorldmap(silent = false) {
    this._closeOverlay('isMapOpen', this.worldmapScreen, silent);
    document.body.classList.remove('is-map-open'); // БАГ-ФИКС №34: вернуть радар
  }

  /**
   * Базовый слой карты мира: биомы из sampler.getBiomeId (пороги те же, что у
   * генератора чанков) + туман войны из посещённых чанков. Строится ОДИН раз
   * при первом открытии (~100 мс — это меню, не кадр); флаг сбрасывается из
   * main при необходимости (пока мир неизменен — ни разу).
   */
  _buildWorldmapBase() {
    const cm = this.game?.chunkManager;
    if (!cm || this._worldmapBuilt) return;
    const sampler = cm.sampler;
    const SIZE = 320;               // px
    // П.3: масштаб карты следует за фактическим радиусом мира
    // (worldRadiusInChunks), а не зашитой константой. Мир ужали до 16 чанков
    // (~1.1 км полуоси) — покрытие 2176x2176 м, ~6.8 м на пиксель.
    const half = (cm.worldRadiusInChunks + 1) * cm.chunkSize; // 1088 м
    const METERS_PER_PIXEL = (half * 2) / SIZE;
    this._worldmapHalf = half;
    this._worldmapMpp = METERS_PER_PIXEL;
    if (!this._worldmapBase) {
      this._worldmapBase = document.createElement('canvas');
      this._worldmapBase.width = SIZE;
      this._worldmapBase.height = SIZE;
      this._worldmapBaseCtx = this._worldmapBase.getContext('2d');
    }
    const ctx = this._worldmapBaseCtx;
    const image = ctx.createImageData(SIZE, SIZE);
    const data = image.data;
    let offset = 0;
    for (let py = 0; py < SIZE; py += 1) {
      const worldZ = -half + py * METERS_PER_PIXEL;
      for (let px = 0; px < SIZE; px += 1) {
        const worldX = -half + px * METERS_PER_PIXEL;
        let rgb = RGB_MAP_VOID;
        if (sampler.voidValue(worldX, worldZ) >= 0.45) {
          const biome = sampler.getBiomeId(worldX, worldZ);
          rgb = MAP_BIOME_COLORS[biome] ?? RGB_MAP_VOID;
        } else {
          const bridge = sampler.bridgeValue(worldX, worldZ);
          if (bridge > 0.45 && bridge < 0.55) rgb = RGB_MAP_BRIDGE;
        }
        // База мировой карты намеренно поднимается по яркости: палитра общая
        // с радаром-миникартой (там темнота — фишка), но на большом обзоре под
        // мягким туманом войны открытое должно читаться сочно и ясно.
        data[offset] = Math.min(255, rgb[0] * 1.6 + 22);
        data[offset + 1] = Math.min(255, rgb[1] * 1.6 + 22);
        data[offset + 2] = Math.min(255, rgb[2] * 1.6 + 24);
        data[offset + 3] = 255;
        offset += 4;
      }
    }
    ctx.putImageData(image, 0, 0);
    this._worldmapBuilt = true;
    this._renderWorldmapLegend(); // БАГ-ФИКС №24: легенда значков под картой
  }

  /**
   * МЯГКИЙ ТУМАН ВОЙНЫ (пожелание): тяжёлая вуаль над неизведанным, в которой
   * посещённые чанки пробивают окна с перьевой кромкой. Соседние окна сливаются
   * в «континент памяти»; граница известного размыта — при апскейле на экран
   * (smoothing) это читается как честный блюр. Пересборка происходит ТОЛЬКО
   * когда вырос счётчик посещённых чанков — драг/зум туман не трогают.
   */
  _buildWorldmapFog(gs) {
    const visited = gs?.visitedChunks ?? {};
    let count = 0;
    for (const _ in visited) count += 1; // без Object.keys — лишний массив не нужен
    if (this._fogCanvas && count === this._fogCount) return;
    this._fogCount = count;
    const BASE = this._worldmapBase ? this._worldmapBase.width : 320;
    if (!this._fogCanvas) {
      this._fogCanvas = document.createElement('canvas');
      this._fogCanvas.width = BASE;
      this._fogCanvas.height = BASE;
      this._fogCtx = this._fogCanvas.getContext('2d');
    }
    const f = this._fogCtx;
    const HALF = this._worldmapHalf ?? 1088;
    const MPP = this._worldmapMpp ?? 6.8;
    f.save();
    f.globalCompositeOperation = 'source-over';
    f.clearRect(0, 0, BASE, BASE);
    f.fillStyle = 'rgba(5, 3, 15, 0.8)';
    f.fillRect(0, 0, BASE, BASE);
    f.globalCompositeOperation = 'destination-out';
    const R = (64 * 0.92) / MPP; // окно чуть шире чанка: швы соседей перекрыты
    for (const key in visited) {
      const sep = key.indexOf('|');
      const cx = Number(key.slice(0, sep));
      const cz = Number(key.slice(sep + 1));
      const bx = (cx * 64 + 32 + HALF) / MPP; // центр чанка в пикселях базы
      const bz = (cz * 64 + 32 + HALF) / MPP;
      const g = f.createRadialGradient(bx, bz, R * 0.3, bx, bz, R);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.66, 'rgba(255,255,255,0.92)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      f.fillStyle = g;
      f.beginPath();
      f.arc(bx, bz, R, 0, Math.PI * 2);
      f.fill();
    }
    f.restore();
  }

  /** Перерисовка карты при открытии: база + туман войны + POI + игрок. */
  renderWorldmap() {
    const { gs, player } = this.game ?? {};
    if (!player || !this.worldmapCtx || !this._worldmapBase) return;
    const ctx = this.worldmapCtx;
    const VIEW = this.worldmapCanvas.width; // 480
    const BASE = this._worldmapBase.width;  // 320

    // ЗУМ [КОЛЕСО] + ПАНОРАМА [ЗАЖАТЬ]: вьюпорт вырезает кусок базы вокруг
    // ПАНОРАМИРУЕМОГО центра (по умолчанию — игрок, ставится в openWorldmap).
    // При отдалении дальше «весь мир» вид жёстко центрируется — карта
    // больше не «уезжает в угол» на максимальном минусе колеса.
    const HALF = this._worldmapHalf ?? 1088;
    const MPP = this._worldmapMpp ?? 6.8;
    const zoom = Math.min(4, Math.max(0.6, this._mapZoom ?? 1));
    const srcSize = Math.min(BASE, BASE / zoom);
    const margin = srcSize / 2;
    let cxb = (this._mapCenter.x + HALF) / MPP;
    let czb = (this._mapCenter.z + HALF) / MPP;
    if (srcSize >= BASE) {
      cxb = BASE / 2;
      czb = BASE / 2;
    } else {
      cxb = Math.max(margin, Math.min(BASE - margin, cxb));
      czb = Math.max(margin, Math.min(BASE - margin, czb));
    }
    // Кламп пишем обратно: драг не копит «невидимый» заезд за край мира.
    this._mapCenter.x = cxb * MPP - HALF;
    this._mapCenter.z = czb * MPP - HALF;
    const sx = cxb - margin;
    const sz = czb - margin;
    this._mapView = { sx, sz, srcSize }; // клик по карте читает ту же проекцию

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, VIEW, VIEW);
    ctx.drawImage(this._worldmapBase, sx, sz, srcSize, srcSize, 0, 0, VIEW, VIEW);

    // Единая проекция кадра: мир → canvas (все слои ниже рисуют через неё).
    const worldToMap = (wx) => ((wx + HALF) / MPP - sx) * (VIEW / srcSize);

    // --- ТУМАН ВОЙНЫ v2: тяжёлая вуаль с МЯГКИМИ окнами памяти. Канвас
    // пересобирается только при росте счётчика посещённых чанков, а мягкий
    // апскейл (smoothing on) размывает границы — неизведанное затемнено
    // и «заблюрено» равномерно, без блоков-плиток прошлой версии.
    this._buildWorldmapFog(gs);
    if (this._fogCanvas) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this._fogCanvas, sx, sz, srcSize, srcSize, 0, 0, VIEW, VIEW);
      ctx.imageSmoothingEnabled = false;
    }

    // --- POI: открытые места — те же иконки-глифы, что на радаре (БАГ-ФИКС
    // №24: расшифровка — в легенде под картой; №26: размер значка растёт с
    // зумом, а вылетевшие за край не рисуются — текстовой россыпи больше нет).
    const iconSize = Math.min(20, Math.max(11, 8 * Math.sqrt(zoom)));
    for (const poi of gs?.discovered ?? []) {
      const mx = worldToMap(poi.x);
      const my = worldToMap(poi.z);
      if (mx < -iconSize || mx > VIEW + iconSize || my < -iconSize || my > VIEW + iconSize) continue;
      ctx.drawImage(this._poiIcon(poi.type), mx - iconSize / 2, my - iconSize / 2, iconSize, iconSize);
    }
    ctx.font = '10px monospace';
    ctx.textBaseline = 'top';

    // --- П.3 «ШЁПОТ ВЕТРА»: пульсирующая золотая метка дневного слуха.
    // Источник данных — main (game.getRumor), метка живёт один игровой день.
    const rumor = this.game?.getRumor?.();
    if (rumor) {
      const rx = worldToMap(rumor.x);
      const ry = worldToMap(rumor.z);
      const pulse = 0.55 + 0.45 * Math.sin(performance.now() / 260);
      ctx.strokeStyle = `rgba(255, 214, 102, ${pulse})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(rx - 5, ry - 5, 10, 10);
      ctx.fillStyle = `rgba(255, 214, 102, ${pulse})`;
      ctx.font = 'bold 10px monospace';
      ctx.fillText('?', rx - 3, ry - 4);
      ctx.font = '10px monospace';
      ctx.lineWidth = 1;
    }

    // --- П.4: СВОИ МЕТКИ — лазурные ромбы (клик по карте ставит/снимает).
    // Активная (последняя поставленная — с неё «министрелка» на радаре)
    // получает золотое пульсирующее кольцо.
    const activePin = this.game?.getActivePin?.();
    for (const pin of this.game?.getPins?.() ?? []) {
      const mx = worldToMap(pin.x);
      const mz = worldToMap(pin.z);
      ctx.fillStyle = '#7fd6ff';
      ctx.save();
      ctx.translate(mx, mz);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-3.4, -3.4, 6.8, 6.8);
      ctx.restore();
      if (activePin && Math.abs(pin.x - activePin.x) < 0.01 && Math.abs(pin.z - activePin.z) < 0.01) {
        const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 240);
        ctx.strokeStyle = `rgba(255, 214, 102, ${pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mx, mz, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    }

    // --- П.12: СЛЕД КРОЛИКА — дрожащая алая метка, пока Немезида в мире.
    const nemesisMark = this.game?.getNemesisMark?.();
    if (nemesisMark) {
      const nx = worldToMap(nemesisMark.x);
      const nz = worldToMap(nemesisMark.z);
      const jitter = Math.sin(performance.now() / 90) * 1.5;
      ctx.fillStyle = '#ff3b4c';
      ctx.fillRect(nx - 4 + jitter, nz - 4, 8, 8);
      ctx.fillStyle = 'rgba(255, 59, 76, 0.85)';
      ctx.font = 'bold 9px monospace';
      ctx.fillText('КРОЛИК', nx + 6, nz - 5);
      ctx.font = '10px monospace';
    }

    // --- П.7: БРОДЯЧИЙ ТОРГОВЕЦ — золотая метка дневного лотка.
    const traderMark = this.game?.getTraderMark?.();
    if (traderMark) {
      const tx = worldToMap(traderMark.x);
      const tz = worldToMap(traderMark.z);
      const gleam = 0.7 + 0.3 * Math.sin(performance.now() / 300);
      ctx.fillStyle = `rgba(255, 209, 102, ${gleam})`;
      ctx.beginPath();
      ctx.arc(tx, tz, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 232, 176, 0.9)';
      ctx.font = 'bold 9px monospace';
      ctx.fillText('ТОРГ', tx + 6, tz - 4);
      ctx.font = '10px monospace';
    }

    // --- ИГРОК: зелёная стрелка направления. ---
    const px = worldToMap(player.body.position.x);
    const py = worldToMap(player.body.position.z);
    ctx.fillStyle = '#aef3c9';
    ctx.fillRect(px - 3, py - 3, 7, 7);
    ctx.strokeStyle = '#aef3c9';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - Math.sin(player.cameraYaw) * 12, py - Math.cos(player.cameraYaw) * 12);
    ctx.stroke();
  }

  /** main.js зовёт, когда появился новый POI: перерисовать при следующем открытии. */
  markWorldmapDirty() {
    // Туман войны и POI рисуются в renderWorldmap() каждое открытие —
    // базовый слой биомов остаётся (мир неизменен). Достаточно ничего не делать.
  }

  // ---------------------------------------------------------------------------
  // RPG: КРАФТ (станции и алтарь)
  // ---------------------------------------------------------------------------

  openCrafting(stationId) {
    if (this.isCraftingOpen || this.isDialogueOpen || !this.game) return;
    if (this.game.player?.isDead) return;
    this.activeStationId = stationId;
    this._openOverlay('isCraftingOpen', this.craftingScreen);
    this.renderCrafting();
  }

  closeCrafting(silent = false) {
    this._closeOverlay('isCraftingOpen', this.craftingScreen, silent);
    if (!silent) this.activeStationId = null;
  }

  renderCrafting() {
    const { gs } = this.game ?? {};
    const station = STATIONS[this.activeStationId];
    if (!gs || !station || !this.craftingList) return;
    this.craftingTitle.textContent = station.name.toUpperCase();
    this.craftingList.replaceChildren();

    const recipes = this.activeStationId === 'altar'
      ? ALTAR_OFFERINGS
      : RECIPES.filter((r) => r.station === this.activeStationId);

    if (this.activeStationId === 'altar' && gs.altarCooldown > 0) {
      const wait = document.createElement('p');
      wait.className = 'crafting__cooldown';
      wait.textContent = `Алтарь переваривает прежнюю жертву: ${Math.ceil(gs.altarCooldown)} с.`;
      this.craftingList.appendChild(wait);
    }

    for (const recipe of recipes) {
      const once = recipe.once && gs.crafted[recipe.id];
      const afford = gs.canAfford(recipe.cost);
      const cooldown = this.activeStationId === 'altar' && gs.altarCooldown > 0;
      const card = document.createElement('article');
      card.className = `crafting__recipe${once ? ' crafting__recipe--crafted' : ''}`;
      const head = document.createElement('div');
      head.className = 'crafting__recipe-head';
      head.innerHTML = `<strong>${recipe.name}</strong><span class="crafting__cost${afford ? '' : ' crafting__cost--poor'}">${formatCost(recipe.cost, RESOURCE_NAMES)}</span>`;
      const desc = document.createElement('p');
      desc.textContent = recipe.desc;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'crafting__craft-btn';
      button.textContent = once ? 'УЖЕ СОЗДАНО' : station.verb;
      button.disabled = once || !afford || cooldown;
      button.addEventListener('click', () => this.onCraft?.(recipe));
      card.append(head, desc, button);
      this.craftingList.appendChild(card);
    }

    // Панель припасов внизу.
    if (this.craftingResources) {
      const parts = Object.keys(RESOURCE_NAMES)
        .map((id) => `${RESOURCE_NAMES[id]} ${gs.resources[id] ?? 0}`);
      this.craftingResources.textContent = `ПРИПАСЫ:  ${parts.join('  •  ')}`;
    }
  }

  // ---------------------------------------------------------------------------
  // RPG: КОНЦОВКИ / ОТДЫХ
  // ---------------------------------------------------------------------------

  /** Экран концовки: { title, text, artHint } + статистика забега. */
  showEnding({ title, text }, statsLines = []) {
    if (!this.endingScreen) return;
    this.closeDialogue();
    this.closeInventory();
    this.closeJournal();
    this.closeCharacter();
    this.closeWorldmap();
    this.closeCrafting();
    this.endingTitle.textContent = title;
    this.endingText.textContent = text;
    this.endingStats.replaceChildren();
    for (const line of statsLines) {
      const row = document.createElement('div');
      row.textContent = line;
      this.endingStats.appendChild(row);
    }
    this._openOverlay('isEndingOpen', this.endingScreen);
  }

  closeEnding(silent = true) {
    this._closeOverlay('isEndingOpen', this.endingScreen, silent);
  }

  /** Оверлей отдыха у очага: main управляет затемнением 10 секунд сна. */
  setRestOverlay(visible, label = '') {
    this.restOverlay?.classList.toggle('is-hidden', !visible);
    if (this.restLabel && label) this.restLabel.textContent = label;
  }

  /**
   * OFFSCREEN-КЭШ: попиксельная отрисовка топографии 600x600 м вокруг (cx, cz).
   * Та же математика, что у генератора мира: бездна / карты-мосты / шесть
   * биомов / колонии грибов / деревья / шестерни.
   * 57 600 семплов шума — поэтому метод вызывается только при уходе игрока
   * от центра кэша дальше 100 м, а не каждый кадр.
   */
  _redrawMapCache(sampler, cx, cz) {
    if (!this.mapCacheCtx || !this._mapCacheImage) return;
    this.mapCacheCtx.clearRect(0, 0, 240, 240);

    const data = this._mapCacheImage.data;
    let offset = 0;
    for (let py = 0; py < 240; py += 1) {
      const worldZ = cz - 300 + py * 2.5;
      for (let px = 0; px < 240; px += 1) {
        const worldX = cx - 300 + px * 2.5;
        let rgb;
        if (sampler.voidValue(worldX, worldZ) < 0.45) {
          const bridge = sampler.bridgeValue(worldX, worldZ);
          rgb = (bridge > 0.45 && bridge < 0.55) ? RGB_BRIDGE : RGB_VOID;
        } else {
          // RPG: шесть биомов через getBiomeId (0..5).
          const biome = sampler.getBiomeId(worldX, worldZ);
          if (biome === 0) {
            // getHeight (7 семплов шума) — лениво, только после порога поля.
            rgb = (sampler.field01(worldX, worldZ, 0.021, 512.3) > 0.62
              && sampler.getHeight(worldX, worldZ) < 4.5) ? RGB_MUSHROOM : RGB_WASTE;
          } else if (biome === 1) {
            rgb = sampler.field01(worldX, worldZ, 0.017, 313.3) > 0.4 ? RGB_TREE : RGB_FOREST;
          } else if (biome === 2) {
            rgb = sampler.field01(worldX, worldZ, 0.015, -424.2) > 0.56 ? RGB_GEAR : RGB_CLOCK;
          } else {
            rgb = MAP_BIOME_COLORS[biome] ?? RGB_WASTE; // кристалл/болото/пепел
          }
        }
        data[offset] = rgb[0];
        data[offset + 1] = rgb[1];
        data[offset + 2] = rgb[2];
        data[offset + 3] = 255;
        offset += 4;
      }
    }
    this.mapCacheCtx.putImageData(this._mapCacheImage, 0, 0);
  }

  /**
   * СПРИНТ 4: миникарта-радар. Игрок в центре (зелёный) со штрихом взгляда,
   * враги — красные (Немезида — белая и крупнее), невскрытые сундуки — золото.
   * НОЛЬ аллокаций: только числа, строки цветов — константы движка ниже.
   * chunkManager передаётся целиком: сундуки читаются из активных чанков
   * без промежуточных массивов.
   */
  updateMinimap(player, enemies, chunkManager) {
    const ctx = this.minimapContext;
    if (!ctx) return;
    const size = this.minimap.width;          // 150
    const half = size * 0.5;                  // центр = игрок
    const scale = half / this.minimapRadiusMeters; // пикселей на метр
    const px = player.body.position.x;
    const pz = player.body.position.z;

    // === СЛОЙ 0: очистка + КРУГЛАЯ ОБРЕЗКА (Шаг 2) ===
    // Всё, что рисуется ниже (квадраты рельефа в том числе), клипается кругом
    // радара — углы канваса больше не «вылезают» из-под CSS border-radius.
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.clip();

    // === СЛОЙ 1: ТОПОГРАФИЯ ИЗ OFFSCREEN-КЭША ===
    // Перерисовываем кэш ТОЛЬКО когда игрок ушёл от центра кэша на 100+ м.
    // Запас честный: кэш покрывает 300 м от центра, радар просит 180, значит
    // даже на пороге срабатывания (100 м) картинки хватает с запасом в 20 м.
    if (Math.hypot(px - this.cacheCenter.x, pz - this.cacheCenter.z) > 100) {
      this.cacheCenter.x = px;
      this.cacheCenter.z = pz;
      this._redrawMapCache(chunkManager.sampler, px, pz);
    }

    // Блит кэша со смещением: центр радара (75,75) должен показать точку
    // кэша, соответствующую ТЕКУЩЕЙ позиции игрока (центр кэша 120,120 +
    // смещение игрока в пикселях кэша). Масштаб: 360 м обзора = 144 px кэша
    // на 150 px радара => 150/144. Smoothing выключен — пиксели кристальные.
    const dxPixels = (px - this.cacheCenter.x) / 2.5;
    const dzPixels = (pz - this.cacheCenter.z) / 2.5;
    const drawScale = 150 / 144;
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.translate(75, 75);
    ctx.scale(drawScale, drawScale);
    ctx.drawImage(this.mapCacheCanvas, -120 - dxPixels, -120 - dzPixels);
    ctx.restore();

    // === СЛОЙ 2: полупрозрачная вуаль + сетка радара поверх рельефа ===
    ctx.fillStyle = MINIMAP_VEIL;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = MINIMAP_RING;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(half, 4);
    ctx.lineTo(half, size - 4);
    ctx.moveTo(4, half);
    ctx.lineTo(size - 4, half);
    ctx.stroke();

    // === СЛОЙ 3+: сущности (сундуки -> враги -> игрок, важное — сверху) ===

    // Сундуки: золотые точки из chestSpawns активных чанков.
    // ШАГ 4: сущности — ТОЛЬКО в 40 м. Рельеф виден на все 180, но добыча
    // и угрозы не выдают себя через полкарты: радар — карта, а не всевидение.
    ctx.fillStyle = MINIMAP_CHEST;
    for (const chunk of chunkManager.chunks.values()) {
      for (let i = 0; i < chunk.chestSpawns.length; i += 1) {
        const chest = chunk.chestSpawns[i];
        if (chest.opened) continue;
        const dx = chest.x - px;
        const dz = chest.z - pz;
        if (dx * dx + dz * dz > MINIMAP_ENTITY_RANGE_SQ) continue;
        // ШАГ 4: метки крупнее — на радиусе 180 м прежние 3px терялись.
        ctx.fillRect(half + dx * scale - 2, half + dz * scale - 2, 4, 4);
      }
    }

    // Враги: красные; Белый Кролик — белый и заметно крупнее (он ВАЖНЕЕ).
    // RPG: союзники-осколки — фиолетовые.
    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy.isAlive) continue;
      const dx = enemy.body.position.x - px;
      const dz = enemy.body.position.z - pz;
      if (dx * dx + dz * dz > MINIMAP_ENTITY_RANGE_SQ) continue;
      if (enemy.isNemesis) {
        ctx.fillStyle = MINIMAP_NEMESIS;
        ctx.fillRect(half + dx * scale - 3, half + dz * scale - 3, 7, 7);
      } else if (enemy.isAlly) {
        ctx.fillStyle = MINIMAP_ALLY;
        ctx.fillRect(half + dx * scale - 2, half + dz * scale - 2, 5, 5);
      } else {
        ctx.fillStyle = MINIMAP_ENEMY;
        ctx.fillRect(half + dx * scale - 2, half + dz * scale - 2, 5, 5);
      }
    }

    // Игрок: зелёный маркер в центре + штрих направления взгляда.
    // forward в мире = (-sin(yaw), -cos(yaw)); карта north-up: X->вправо, Z->вниз.
    ctx.fillStyle = MINIMAP_PLAYER;
    ctx.fillRect(half - 2, half - 2, 5, 5);
    ctx.strokeStyle = MINIMAP_PLAYER;
    ctx.beginPath();
    ctx.moveTo(half, half);
    ctx.lineTo(half - Math.sin(player.cameraYaw) * 9, half - Math.cos(player.cameraYaw) * 9);
    ctx.stroke();

    // === БАГ-ФИКС №23: ИКОНКИ ВМЕСТО ТЕКСТА ===
    // Подписи названий накладывались друг на друга до нечитаемости. Теперь
    // радар несёт глифы типов мест (ближние — ярко, 90+ м бледнеют, 150+ м
    // не показываем), а расшифровка иконок живёт на полной карте [M].
    const discovered = this.game?.gs?.discovered;
    if (discovered && discovered.length > 0) {
      const list = this._minimapPois;
      list.length = 0;
      for (let i = 0; i < discovered.length; i += 1) {
        const poi = discovered[i];
        const dx = poi.x - px;
        const dz = poi.z - pz;
        const dist = Math.hypot(dx, dz);
        if (dist > 150 || !poi.label) continue;
        list.push({ poi, dist });
      }
      list.sort((a, b) => a.dist - b.dist);
      const shown = Math.min(list.length, 9);
      for (let i = 0; i < shown; i += 1) {
        const { poi, dist } = list[i];
        const lx = half + (poi.x - px) * scale;
        const lz = half + (poi.z - pz) * scale;
        // Дальние глифы садятся в блеклость; размер чуть сжимается с дистанцией.
        const fadeA = dist <= 70 ? 1 : Math.max(0.3, 1 - (dist - 70) / 80);
        const iconSize = dist <= 70 ? 15 : 13;
        ctx.globalAlpha = fadeA;
        ctx.drawImage(this._poiIcon(poi.type), lx - iconSize / 2, lz - iconSize / 2, iconSize, iconSize);
        ctx.globalAlpha = 1;
      }
    }

    // === П.2: «МИНИСТРЕЛКА» — стрелка-компас на свою метку ===
    // Когда метка поставлена на мировой карте, на ободке радара живёт
    // лазурная стрелочка, указывающая направление до неё (+ дистанция).
    const activePin = this.game?.getActivePin?.();
    if (activePin) {
      const dx = activePin.x - px;
      const dz = activePin.z - pz;
      const len = Math.hypot(dx, dz);
      if (len > 1.5) {
        const nx = dx / len;
        const nz = dz / len;
        const rim = half - 10;
        const ax = half + nx * rim;
        const az = half + nz * rim;
        const pulse = 0.65 + 0.35 * Math.sin(performance.now() / 240);
        ctx.save();
        ctx.translate(ax, az);
        ctx.rotate(Math.atan2(nz, nx));
        ctx.fillStyle = `rgba(127, 214, 255, ${pulse})`;
        ctx.beginPath();
        ctx.moveTo(7, 0);
        ctx.lineTo(-4, -4.6);
        ctx.lineTo(-2.2, 0);
        ctx.lineTo(-4, 4.6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        // Дистанция цифрой чуть внутрь обода.
        const distText = len >= 100 ? `${Math.round(len)}` : `${len.toFixed(0)}`;
        ctx.fillStyle = 'rgba(127, 214, 255, 0.85)';
        ctx.font = '8px monospace';
        ctx.textBaseline = 'middle';
        const tx = half + nx * (rim - 11) - 6;
        const tz = half + nz * (rim - 11);
        ctx.fillText(distText, tx, tz);
      }
    }

    // ШАГ 2: снимаем круглый клип. save/restore строго парные — метод не
    // имеет ранних return'ов после clip(), стек состояний не течёт.
    ctx.restore();
  }

  /**
   * БАГ-ФИКС №23/№24: ИКОНКИ-ГЛИФЫ POI. Рисуются один раз на 16×16 канвас и
   * дальше blit'ятся куда угодно (радар, карта мира, легенда). Тёмная
   * подложка-плашка + цветной силуэт типа — читается на любом фоне без слов.
   */
  _poiIcon(type) {
    let cv = this._poiIcons.get(type);
    if (cv) return cv;
    cv = document.createElement('canvas');
    cv.width = 16; cv.height = 16;
    const c = cv.getContext('2d');
    const color = MINIMAP_POI_COLORS[type] ?? '#ffffff';
    c.fillStyle = 'rgba(4, 2, 9, 0.72)';
    c.beginPath();
    c.arc(8, 8, 7.7, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = color;
    switch (type) {
      case 'camp': // палатка-треугольник с дверцей
        c.beginPath(); c.moveTo(8, 2.6); c.lineTo(14, 13); c.lineTo(2, 13); c.closePath(); c.fill();
        c.fillStyle = 'rgba(4,2,9,0.85)'; c.fillRect(7, 10, 2, 3);
        break;
      case 'npc': // житель: голова-круг + тело
        c.beginPath(); c.arc(8, 5.4, 2.3, 0, Math.PI * 2); c.fill();
        c.fillRect(4.9, 8.6, 6.2, 5);
        break;
      case 'shrine': // ромб-длань с ядром
        c.beginPath(); c.moveTo(8, 1.8); c.lineTo(14.2, 8); c.lineTo(8, 14.2); c.lineTo(1.8, 8); c.closePath(); c.fill();
        c.fillStyle = 'rgba(4,2,9,0.85)'; c.beginPath(); c.arc(8, 8, 1.9, 0, Math.PI * 2); c.fill();
        break;
      case 'station': // станок-Т: столешница + стойка
        c.fillRect(2.6, 3.4, 10.8, 3.1);
        c.fillRect(6.3, 6.5, 3.4, 6.6);
        break;
      case 'altar': // чаша алтаря: кубок + нога + подошва
        c.fillRect(4, 2.8, 8, 3.6);
        c.fillRect(7, 6.4, 2, 4.4);
        c.fillRect(4.4, 10.8, 7.2, 2.2);
        break;
      case 'dungeon': // логово: пасть-треугольник вниз с глазами
        c.beginPath(); c.moveTo(2.2, 2.8); c.lineTo(13.8, 2.8); c.lineTo(8, 13.8); c.closePath(); c.fill();
        c.fillStyle = 'rgba(4,2,9,0.9)';
        c.beginPath(); c.arc(6.2, 4.6, 1.05, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.arc(9.8, 4.6, 1.05, 0, Math.PI * 2); c.fill();
        break;
      case 'landmark': // постройка: дом с крышей
        c.fillRect(4.2, 7.4, 7.6, 6);
        c.beginPath(); c.moveTo(2.6, 7.6); c.lineTo(8, 2.2); c.lineTo(13.4, 7.6); c.closePath(); c.fill();
        break;
      default: // прочее — квадрат-точка
        c.fillRect(4.5, 4.5, 7, 7);
        break;
    }
    this._poiIcons.set(type, cv);
    return cv;
  }

  /** Легенда значков карты мира [M] — те же глифы, что на радаре.
   *  БАГ-ФИКС №34: вертикальная боковая панель с КРУПНЫМИ значками и именами
   *  (слепая строка-«бормотуха» снизу никем не читалась). */
  _renderWorldmapLegend() {
    if (!this.worldmapLegend || this._legendBuilt) return;
    this._legendBuilt = true;
    const NAMES = { npc: 'житель', camp: 'лагерь', shrine: 'святыня', station: 'станок', altar: 'алтарь', dungeon: 'логово', landmark: 'постройка' };
    const parts = [];
    for (const [type, name] of Object.entries(NAMES)) {
      parts.push(`<div class="lg"><img src="${this._poiIcon(type).toDataURL()}" alt="${name}"><span>${name}</span></div>`);
    }
    parts.push('<div class="lg"><span style="color:#7fd6ff">◆</span><span>твоя метка</span></div>');
    parts.push('<div class="lg"><span style="color:#ffd666">?</span><span>дневной слух</span></div>');
    this.worldmapLegend.innerHTML = parts.join('');
  }

  /**
   * Битмап подписи локации для радара: рендерится ОДИН раз в двух видах —
   * резкий и размытый (ctx.filter blur), дальше кадры лишь blit'ят кэш.
   */
  _poiLabel(text) {
    let entry = this._labelCache.get(text);
    if (entry) return entry;
    const font = '9px monospace';
    const meas = this.minimapContext;
    meas.font = font;
    const w = Math.ceil(meas.measureText(text).width) + 4;
    if (w <= 6) return null;
    const make = (blur) => {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = 13;
      const cc = cv.getContext('2d');
      cc.font = font;
      cc.textBaseline = 'top';
      if (blur) cc.filter = 'blur(1.6px)';
      cc.fillStyle = 'rgba(5, 2, 10, 0.72)';
      cc.fillRect(0, 2, w - 2, 11);
      cc.fillStyle = '#efe3ff';
      cc.fillText(text, 2, 2);
      return cv;
    };
    entry = { sharp: make(false), blurred: make(true) };
    this._labelCache.set(text, entry);
    if (this._labelCache.size > 64) {
      // Амнезия кэша: старые подписи выкидываются (мир не безразмерен).
      const firstKey = this._labelCache.keys().next().value;
      this._labelCache.delete(firstKey);
    }
    return entry;
  }

  setPrompt(text) {
    if (!text) {
      this.prompt.textContent = '';
      this.prompt.classList.add('is-hidden');
      return;
    }
    this.prompt.textContent = text;
    this.prompt.classList.remove('is-hidden');
  }

  showToast(text, type = 'arcane') {
    const line = document.createElement('div');
    line.className = `status-log__line status-log__line--${type}`;
    line.textContent = text;
    this.statusLog.appendChild(line);
    while (this.statusLog.children.length > 4) {
      this.statusLog.firstElementChild.remove();
    }
    window.setTimeout(() => {
      if (line.parentElement) line.remove();
    }, 3700);
  }

  openDialogue(npc, nodeId = 'start') {
    this.activeNpc = npc;
    this.activeNodeId = nodeId;
    this.isDialogueOpen = true;
    this.setFocusGate(false);
    this.dialogue.classList.remove('is-hidden');
    this._renderDialogueNode();
    if (this.onDialogueOpened) this.onDialogueOpened(npc);
  }

  closeDialogue() {
    if (!this.isDialogueOpen) return;
    const closedNpc = this.activeNpc;
    this.isDialogueOpen = false;
    this.activeNpc = null;
    this._visibleChoices = [];
    // П.9: гасим таймер печати, чтобы буквы не «диктовались» в пустоту.
    this._typeFull = '';
    this._stopTypewriter(true);
    this.dialogue.classList.add('is-hidden');
    this.dialogueOptions.replaceChildren();
    if (this.onDialogueClosed) this.onDialogueClosed(closedNpc);
  }

  showDeath() {
    this.closeDialogue();
    this.closeInventory(); // смерть захлопывает и карманы
    this.closeJournal();
    this.closeCharacter();
    this.closeWorldmap();
    this.closeCrafting();
    this.setPauseVisible(false); // смерть сильнее паузы
    this.setFocusGate(false);
    this.deathScreen.classList.remove('is-hidden');
    this.setPrompt('');
  }

  hideDeath() {
    this.deathScreen.classList.add('is-hidden');
  }

  _renderDialogueNode() {
    if (!this.activeNpc) return;
    const node = this.activeNpc.getDialogueNode(this.activeNodeId);
    this.dialogueSpeaker.textContent = this.activeNpc.name.toUpperCase();
    // П.9: текст «печатается» побуквенно с голосовым блипом (как в Undertale).
    this._startTypewriter(node.text);
    this.dialogueOptions.replaceChildren();

    // RPG: ветви с условием when(ctx) видны, только когда условие живо
    // (квестовые предложения, выкупленные долги, мирный финал Королевы).
    const ctx = this.activeNpc.ctx;
    this._visibleChoices = node.choices.filter(
      (choice) => typeof choice.when !== 'function' || (ctx ? choice.when(ctx) : false),
    );

    this._visibleChoices.forEach((choice, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dialogue__option';
      button.textContent = `[${index + 1}] ${choice.text}`;
      button.addEventListener('click', () => this._choose(index));
      this.dialogueOptions.appendChild(button);
    });
  }

  // ---------------------------------------------------------------------------
  // П.9: ПИШУЩАЯ МАШИНКА — текст реплики появляется посимвольно и «говорит»
  // ---------------------------------------------------------------------------

  /**
   * Запустить печать текста реплики. Каждая вторая непробельная буква
   * издаёт короткий блип (голос собеседника — его высота считается из
   * имени NPC, чтобы у каждого был узнаваемый тембр).
   */
  _startTypewriter(text) {
    this._stopTypewriter();
    this._typeFull = String(text ?? '');
    this._typeIndex = 0;
    this._blipCounter = 0;
    this.dialogueText.textContent = '';
    if (this._typeFull.length === 0) return;
    // Тембр голоса: короткие имена звучат выше, длинные — ниже (стабильно).
    const speaker = this.activeNpc?.name ?? '';
    this._typePitch = Number.isFinite(this.activeNpc?.dialoguePitch)
      ? this.activeNpc.dialoguePitch
      : 0.92 + (speaker.length % 5) * 0.09;

    this._typeTimer = window.setInterval(() => {
      if (this._typeIndex >= this._typeFull.length) {
        this._stopTypewriter(true);
        return;
      }
      // Пробелы «бесплатны»: прихватываем сразу следующий символ, чтобы
      // печать не спотыкалась на каждом слове.
      let typed = this._typeFull[this._typeIndex];
      this._typeIndex += 1;
      if (typed === ' ' && this._typeIndex < this._typeFull.length) {
        typed += this._typeFull[this._typeIndex];
        this._typeIndex += 1;
      }
      this.dialogueText.textContent += typed;
      const audible = typed.replace(/\s/g, '');
      if (audible.length > 0) {
        this._blipCounter += audible.length;
        if (this._blipCounter >= 2) {
          this._blipCounter = 0;
          this.dialogueBlip?.(this._typePitch);
        }
      }
    }, 22);
  }

  /** Остановить таймер печати. keepRendered=true — текст уже допечатан. */
  _stopTypewriter(keepRendered = false) {
    if (this._typeTimer) {
      window.clearInterval(this._typeTimer);
      this._typeTimer = null;
    }
    if (!keepRendered && this.dialogueText) {
      this.dialogueText.textContent = this._typeFull;
    }
    this._typeIndex = this._typeFull.length;
  }

  /**
   * Мгновенно допечатать реплику. Возвращает true, если печать ещё шла
   * (значит, событие пользователя «потрачено» на ускорение, а не на выбор).
   */
  _completeTypewriter() {
    if (!this._typeTimer) return false;
    this._stopTypewriter();
    return true;
  }

  _choose(index) {
    if (!this.isDialogueOpen || !this.activeNpc) return;
    // БАГ-ФИКС №10: click, пришедший вслед за допечатывающим pointerdown'ом,
    // — тот же жест: ответ не выбираем (текст уже допечатан им).
    if (performance.now() < this._swallowChoiceUntil) {
      this._swallowChoiceUntil = 0;
      return;
    }
    // П.9: первый клик/цифра во время печати просто допечатывает реплику.
    if (this._completeTypewriter()) return;
    const choice = this._visibleChoices[index];
    if (!choice) return;

    if (choice.effect) this.activeNpc.applyDialogueEffect(choice.effect);
    if (choice.close) {
      this.closeDialogue();
      return;
    }
    this.activeNodeId = choice.next ?? 'start';
    this._renderDialogueNode();
  }

  _onKeyDown(event) {
    // [I] — переключение инвентаря. Проверяем event.code (физическую клавишу):
    // в русской раскладке на этой же кнопке живёт [Ш], и code остаётся 'KeyI'.
    if (event.code === 'KeyI' && !this.isDialogueOpen && !this.isEndingOpen) {
      event.preventDefault();
      this.closeJournal(); this.closeCharacter(); this.closeWorldmap(); this.closeCrafting();
      this.toggleInventory();
      return;
    }
    // RPG: журнал [J], персонаж [K], карта [M] — те же правила экранов.
    if (event.code === 'KeyJ' && !this.isDialogueOpen && !this.isEndingOpen) {
      event.preventDefault();
      if (!this.isJournalOpen) this.closeCharacter(), this.closeWorldmap(), this.closeCrafting(), this.closeInventory();
      this.toggleJournal();
      return;
    }
    if (event.code === 'KeyK' && !this.isDialogueOpen && !this.isEndingOpen) {
      event.preventDefault();
      if (!this.isCharacterOpen) this.closeJournal(), this.closeWorldmap(), this.closeCrafting(), this.closeInventory();
      this.toggleCharacter();
      return;
    }
    if (event.code === 'KeyM' && !this.isDialogueOpen && !this.isEndingOpen) {
      event.preventDefault();
      if (!this.isMapOpen) this.closeJournal(), this.closeCharacter(), this.closeCrafting(), this.closeInventory();
      this.toggleWorldmap();
      return;
    }
    if (event.code === 'Escape' && !this.isDialogueOpen && !this.isEndingOpen) {
      // Порядок закрытия: последний открытый экран гаснет первым.
      if (this.isNotesOpen) { event.preventDefault(); this.closeNotes(); return; }
      if (this.isBestiaryOpen) { event.preventDefault(); this.closeBestiary(); return; }
      if (this.isSettingsOpen) { event.preventDefault(); this.hideSettings(); return; }
      if (this.isShareOpen) { event.preventDefault(); this.hideShare(); return; }
      if (this.isLegacyOpen) { event.preventDefault(); this.hideLegacy(); return; }
      if (this.isInventoryOpen) { event.preventDefault(); this.closeInventory(); return; }
      if (this.isJournalOpen) { event.preventDefault(); this.closeJournal(); return; }
      if (this.isCharacterOpen) { event.preventDefault(); this.closeCharacter(); return; }
      if (this.isMapOpen) { event.preventDefault(); this.closeWorldmap(); return; }
      if (this.isCraftingOpen) { event.preventDefault(); this.closeCrafting(); return; }
    }
    // Бестиарий [N] — дверная книга «с кем мы воюем».
    if (event.code === 'KeyN' && !this.isDialogueOpen && !this.isEndingOpen && !this.isMenuOpen) {
      event.preventDefault();
      if (this.isBestiaryOpen) this.closeBestiary(); else this.openBestiary();
      return;
    }
    if (this.isBlockingInput() && !this.isDialogueOpen) return; // экраны глушат цифры диалога

    if (!this.isDialogueOpen) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      // П.9: первый Esc во время печати — допечатать, второй — закрыть.
      if (this._completeTypewriter()) return;
      this.closeDialogue();
      return;
    }
    // RPG: до девяти вариантов ответа (было четыре — новые диалоги шире).
    const match = event.code.match(/^(?:Digit|Numpad)([1-9])$/);
    if (!match) return;
    event.preventDefault();
    this._choose(Number(match[1]) - 1);
  }

  // ---------------------------------------------------------------------------
  // НАКАТ: ОБОЛОЧКА (меню/настройки), КАТСЦЕНЫ, ПОДСКАЗКИ, ТРЕКЕР, БЕСТИАРИЙ
  // ---------------------------------------------------------------------------

  /** main связывает оболочку: кнопки меню, ползунки настроек. */
  bindShell({ onNewGame, onContinue, onSettingsChange, onNGPlus } = {}) {
    this.onNewGame = onNewGame ?? null;
    this.onContinue = onContinue ?? null;
    this.onSettingsChange = onSettingsChange ?? null;
    this.onNGPlus = onNGPlus ?? null;
    this.menuNew?.addEventListener('click', () => this.onNewGame?.());
    this.menuContinue?.addEventListener('click', () => this.onContinue?.());
    this.menuSettings?.addEventListener('click', () => this.showSettings('menu'));
    this.menuNgplus?.addEventListener('click', () => this.onNGPlus?.());
    this.settingsClose?.addEventListener('click', () => this.hideSettings());
    this.notesClose?.addEventListener('click', () => this.closeNotes());
    this.bestiaryClose?.addEventListener('click', () => this.closeBestiary());
    this.cinematicSkip?.addEventListener('click', () => this._skipCinematic());
    // П.9/П.8: крышки Зала Эха и зеркал-памяти.
    this.legacyClose?.addEventListener('click', () => this.hideLegacy());
    this.shareClose?.addEventListener('click', () => this.hideShare());
    this.shareCopy?.addEventListener('click', async () => {
      const text = this.shareText?.value ?? '';
      try {
        await navigator.clipboard.writeText(text);
        this.showToast('Строка забега скопирована. Стекло довольно.', 'arcane');
      } catch {
        this.shareText?.select();
        this.showToast('Выделено — скопируй вручную (Ctrl+C).', 'arcane');
      }
    });
    this.shareApply?.addEventListener('click', () => {
      // main.js решает судьбу строки (валидность, применение).
      this.game?.onShareImport?.(this.shareText?.value ?? '');
    });
    // П.4/П.5: клики по карте — переводим пиксели в мировые координаты.
    // Проекция берётся из последнего кадра renderWorldmap (зум-учётная).
    this.worldmapCanvas?.addEventListener('click', (event) => {
      // Клик, которым ЗАКОНЧИЛСЯ драг-панорамирование, метку не ставит.
      if (this._mapJustDragged) {
        this._mapJustDragged = false;
        return;
      }
      if (!this._worldmapBase) return;
      const view = this._mapView;
      if (!view) return;
      const rect = this.worldmapCanvas.getBoundingClientRect();
      const scaleToCanvas = this.worldmapCanvas.width / rect.width;
      const px = (event.clientX - rect.left) * scaleToCanvas;
      const pz = (event.clientY - rect.top) * scaleToCanvas;
      const HALF = this._worldmapHalf ?? 1088;
      const MPP = this._worldmapMpp ?? 6.8;
      const wx = (px / this.worldmapCanvas.width) * view.srcSize * MPP + view.sx * MPP - HALF;
      const wz = (pz / this.worldmapCanvas.width) * view.srcSize * MPP + view.sz * MPP - HALF;
      // БАГ-ФИКС №25: радиус клика — в ЭКРАННЫХ пикселях (13 px), а не в метрах:
      // прежние «20 м» на отдалённой карте сжимались в ~4 px, и свои метки
      // было почти невозможно снять. main переводит его в пороги снятия.
      const clickRadiusMeters = 13 * (view.srcSize * MPP) / this.worldmapCanvas.width;
      this.game?.onMapClicked?.(wx, wz, clickRadiusMeters);
      this.renderWorldmap();
    });
    // ЗУМ МИРОВОЙ КАРТЫ [M] (пожелание 2, v2): колесо — приближение/отдаление
    // К КУРСОРУ (точка под мышью остаётся на месте — как в настоящих редакторах
    // карт), пределы 0.6×..4×; посмотреть округу помогает драг-панорама.
    this._mapZoom = 1;
    this.worldmapCanvas?.addEventListener('wheel', (event) => {
      event.preventDefault();
      const old = this._mapZoom ?? 1;
      const next = Math.min(4, Math.max(0.6, event.deltaY < 0 ? old * 1.18 : old / 1.18));
      if (next === old) return;
      const view = this._mapView;
      if (view && this._worldmapBase) {
        const rect = this.worldmapCanvas.getBoundingClientRect();
        const W = this.worldmapCanvas.width;
        const scaleToCanvas = W / rect.width;
        const px = (event.clientX - rect.left) * scaleToCanvas;
        const pz = (event.clientY - rect.top) * scaleToCanvas;
        const HALF = this._worldmapHalf ?? 1088;
        const MPP = this._worldmapMpp ?? 6.8;
        const wx = (view.sx + (px / W) * view.srcSize) * MPP - HALF;
        const wz = (view.sz + (pz / W) * view.srcSize) * MPP - HALF;
        const srcNew = Math.min(this._worldmapBase.width, this._worldmapBase.width / next);
        const k = srcNew / view.srcSize;
        this._mapCenter.x = wx + (this._mapCenter.x - wx) * k;
        this._mapCenter.z = wz + (this._mapCenter.z - wz) * k;
      }
      this._mapZoom = next;
      this.renderWorldmap();
    }, { passive: false });

    // ДРАГ-ПАНОРАМА (пожелание): зажал мышь — тянешь мир под курсором.
    // Сдвиг меньше 4px считается обычным кликом (метки/телепорт не сломаны);
    // захваченный pointer гарантирует, что отпускание услышано даже за
    // пределами канваса. Кламп центра делает renderWorldmap.
    this.worldmapCanvas?.addEventListener('pointerdown', (event) => {
      if (!this._mapView) return;
      this._mapDrag = { x: event.clientX, z: event.clientY, moved: false };
      this.worldmapCanvas.setPointerCapture?.(event.pointerId);
      this.worldmapCanvas.classList.add('is-dragging');
      event.preventDefault();
    });
    window.addEventListener('pointermove', (event) => {
      const drag = this._mapDrag;
      if (!drag || !this._mapView) return;
      const dx = event.clientX - drag.x;
      const dz = event.clientY - drag.z;
      if (!drag.moved && Math.abs(dx) + Math.abs(dz) < 4) return;
      drag.moved = true;
      drag.x = event.clientX;
      drag.z = event.clientY;
      const MPP = this._worldmapMpp ?? 6.8;
      const rect = this.worldmapCanvas.getBoundingClientRect();
      const metersPerCssPx = (this._mapView.srcSize * MPP) / rect.width;
      this._mapCenter.x -= dx * metersPerCssPx;
      this._mapCenter.z -= dz * metersPerCssPx;
      this.renderWorldmap();
    });
    window.addEventListener('pointerup', () => {
      if (!this._mapDrag) return;
      if (this._mapDrag.moved) this._mapJustDragged = true;
      this._mapDrag = null;
      this.worldmapCanvas?.classList.remove('is-dragging');
    });

    const apply = () => this.onSettingsChange?.(this.readSettings());
    for (const el of [this.setVolume, this.setSens, this.setQuality, this.setCrt, this.setLang, this.setDifficulty]) {
      el?.addEventListener('change', apply);
      if (el === this.setVolume || el === this.setSens) el?.addEventListener('input', apply);
    }
  }

  /** Вернуть текущие значения виджетов настроек (с дефолтами, если DOM нет). */
  readSettings() {
    return {
      volume: this.setVolume ? Number(this.setVolume.value) : 0.9,
      sensitivity: this.setSens ? Number(this.setSens.value) : 1,
      quality: this.setQuality ? this.setQuality.value : 'medium',
      crt: this.setCrt ? this.setCrt.checked : true,
      lang: this.setLang ? this.setLang.value : 'ru', // п.14
      difficulty: this.setDifficulty ? this.setDifficulty.value : 'normal', // п.10
    };
  }

  /** Выставить виджеты по объекту настроек (при загрузке сохранённых). */
  applySettings(settings) {
    if (!settings) return;
    if (this.setVolume) this.setVolume.value = String(settings.volume ?? 0.9);
    if (this.setSens) this.setSens.value = String(settings.sensitivity ?? 1);
    if (this.setQuality) this.setQuality.value = settings.quality ?? 'medium';
    if (this.setCrt) this.setCrt.checked = settings.crt !== false;
    if (this.setLang) this.setLang.value = settings.lang ?? 'ru'; // п.14
    if (this.setDifficulty) this.setDifficulty.value = settings.difficulty ?? 'normal'; // п.10
  }

  /**
   * П.14: прогон локализации по оболочке — все элементы с [data-i18n]
   * получают текст текущего языка. Безопасно звать в любой момент.
   */
  applyLocale() {
    for (const el of document.querySelectorAll('[data-i18n]')) {
      const key = el.getAttribute('data-i18n');
      const text = t(key);
      if (text && text !== key) el.textContent = text;
    }
  }

  showMainMenu({ hasSave = false, echo = 0 } = {}) {
    if (!this.menuScreen) return;
    this.isMenuOpen = true;
    this.menuScreen.classList.remove('is-hidden');
    document.body.classList.add('is-menu-open');
    if (this.menuContinue) this.menuContinue.classList.toggle('is-hidden', !hasSave);
    // П.1: «Новый круг за стеклом» доступен тем, кто видел хотя бы один финал.
    if (this.menuNgplus) this.menuNgplus.classList.toggle('is-hidden', echo <= 0);
  }

  hideMainMenu() {
    if (!this.menuScreen) return;
    this.isMenuOpen = false;
    this.menuScreen.classList.add('is-hidden');
    document.body.classList.remove('is-menu-open');
  }

  showSettings(returnTo = null) {
    if (!this.settingsModal) return;
    this._settingsReturn = returnTo;
    this.isSettingsOpen = true;
    this.settingsModal.classList.remove('is-hidden');
  }

  hideSettings() {
    if (!this.settingsModal) return;
    this.isSettingsOpen = false;
    this.settingsModal.classList.add('is-hidden');
    if (this._settingsReturn === 'pause') this.setPauseVisible?.(true);
    this._settingsReturn = null;
  }

  // --- П.9: ЗАЛ ЭХА ---
  showLegacy({ cycles = 0, weapons = '—', artifacts = '—', endings = '—', bestiary = '—' } = {}) {
    if (!this.legacyModal) return;
    if (this.legacyCycles) this.legacyCycles.textContent = String(cycles);
    if (this.legacyWeapons) this.legacyWeapons.textContent = weapons;
    if (this.legacyArtifacts) this.legacyArtifacts.textContent = artifacts;
    if (this.legacyEndings) this.legacyEndings.textContent = endings;
    if (this.legacyBestiaryList) this.legacyBestiaryList.textContent = bestiary;
    this.isLegacyOpen = true;
    this.legacyModal.classList.remove('is-hidden');
  }

  hideLegacy() {
    if (!this.legacyModal) return;
    this.isLegacyOpen = false;
    this.legacyModal.classList.add('is-hidden');
  }

  // --- П.8: ЗЕРКАЛА-ПАМЯТИ (экспорт/импорт строкой) ---
  showShare(mode, text = '') {
    if (!this.shareModal) return;
    const isExport = mode === 'export';
    if (this.shareTitle) {
      this.shareTitle.setAttribute('data-i18n', isExport ? 'share_export_title' : 'share_import_title');
      this.shareTitle.textContent = t(isExport ? 'share_export_title' : 'share_import_title');
    }
    if (this.shareText) {
      this.shareText.value = text;
      this.shareText.readOnly = isExport;
      if (!isExport) this.shareText.placeholder = '⟢ вставь строку забега сюда ⟣';
    }
    if (this.shareCopy) this.shareCopy.classList.toggle('is-hidden', !isExport);
    if (this.shareApply) this.shareApply.classList.toggle('is-hidden', isExport);
    this.setPauseVisible(false);
    this.isShareOpen = true;
    this.shareModal.classList.remove('is-hidden');
    if (isExport && this.shareText) this.shareText.select();
  }

  hideShare() {
    if (!this.shareModal) return;
    this.isShareOpen = false;
    this.shareModal.classList.add('is-hidden');
    this.setPauseVisible(true); // зеркала-памяти открываются из паузы
  }

  /** Чёрная вспышка-переход (катсцены, новая игра, загрузка мира). */
  fade(durationMs = 600) {
    if (!this.fadeOverlay) return;
    this.fadeOverlay.style.transitionDuration = `${durationMs}ms`;
    this.fadeOverlay.classList.add('is-visible');
    window.setTimeout(() => this.fadeOverlay?.classList.remove('is-visible'), durationMs + 120);
  }

  /** Катсцена: плашки-титры по очереди, боковые поля, пропуск по клику/[E]. */
  runCinematic(frames, { onDone } = {}) {
    if (!this.cinematicOverlay || !this.cinematicText) { onDone?.(); return; }
    this.isCinematic = true;
    document.body.classList.add('is-cinematic');
    this.cinematicOverlay.classList.remove('is-hidden');
    let index = 0;
    let alive = true;
    const finish = () => {
      if (!alive) return;
      alive = false;
      window.clearTimeout(this._cinematicTimer);
      this.isCinematic = false;
      this._cinematicAbort = null;
      document.body.classList.remove('is-cinematic');
      this.cinematicOverlay.classList.add('is-hidden');
      onDone?.();
    };
    this._cinematicAbort = finish;
    const step = () => {
      if (!alive) return;
      if (index >= frames.length) { finish(); return; }
      const frame = frames[index];
      index += 1;
      this.cinematicText.classList.remove('is-fading-in');
      // Форс-рефлоу: перезапускаем анимацию появления для каждой плашки.
      void this.cinematicText.offsetWidth;
      this.cinematicText.textContent = frame.text;
      this.cinematicText.classList.add('is-fading-in');
      this._cinematicTimer = window.setTimeout(step, Math.max(1200, (frame.dur ?? 4) * 1000));
    };
    step();
  }

  _skipCinematic() {
    this._cinematicAbort?.();
  }

  /** Обучающая подсказка (одна активная). Пустой текст — скрыть. */
  showHint(html) {
    if (!this.hintBar) return;
    if (!html) { this.hideHint(); return; }
    this.hintBar.innerHTML = html;
    this.hintBar.classList.remove('is-hidden');
  }

  hideHint() {
    if (!this.hintBar) return;
    this.hintBar.classList.add('is-hidden');
  }

  /**
   * Трекер задачи: { title, text, distance } — обновление раз в секунду из
   * main; null/undefined — скрыть панель целиком.
   */
  updateTracker(info) {
    if (!this.tracker) return;
    if (!info) { this.tracker.classList.add('is-hidden'); return; }
    this.tracker.classList.remove('is-hidden');
    if (this.trackerTitle) this.trackerTitle.textContent = info.title ?? '';
    if (this.trackerText) this.trackerText.textContent = info.text ?? '';
    if (this.trackerDist) {
      this.trackerDist.textContent = Number.isFinite(info.distance)
        ? `${Math.max(1, Math.round(info.distance))} м`
        : '';
    }
  }

  /** Читалка записок/страниц (Дневник прошлых гостей, письма Г.). */
  read({ title = 'Записка', text = '', foot = '' } = {}) {
    if (!this.notesReader) return;
    this.closeInventory();
    if (this.isNotesOpen) return;
    this.isNotesOpen = true;
    if (this.notesTitle) this.notesTitle.textContent = title;
    if (this.notesBody) this.notesBody.textContent = text;
    if (this.notesFoot) this.notesFoot.textContent = foot;
    this.notesReader.classList.remove('is-hidden');
    this.onOverlayOpened?.();
  }

  closeNotes() {
    if (!this.isNotesOpen) return;
    this.isNotesOpen = false;
    this.notesReader?.classList.add('is-hidden');
    this.onOverlayClosed?.();
  }

  openBestiary() {
    if (!this.bestiaryScreen || this.isBestiaryOpen) return;
    this.closeInventory();
    this.closeJournal(true);
    this.closeCharacter(true);
    this.closeWorldmap(true);
    this.closeCrafting(true);
    this.isBestiaryOpen = true;
    this.renderBestiary();
    this.bestiaryScreen.classList.remove('is-hidden');
    this.setFocusGate(false);
    this.onOverlayOpened?.();
  }

  closeBestiary(silent = false) {
    if (!this.isBestiaryOpen) return;
    this.isBestiaryOpen = false;
    this.bestiaryScreen?.classList.add('is-hidden');
    if (!silent) this.onOverlayClosed?.();
  }

  /** Бестиарий: встреченные враги из gs.bestiary[], остальные — «???». */
  renderBestiary() {
    if (!this.bestiaryList) return;
    const seen = new Set(this.game?.gs?.bestiary ?? []);
    this.bestiaryList.replaceChildren();
    for (const entry of BESTIARY) {
      const row = document.createElement('article');
      const known = seen.has(entry.id);
      row.className = `bestiary-card${known ? '' : ' is-locked'}`;
      const name = document.createElement('strong');
      name.textContent = known ? entry.name : '???';
      const desc = document.createElement('p');
      desc.textContent = known ? entry.desc : 'Ещё не встречался. Записи прошлых гостей молчат о нём.';
      const hint = document.createElement('em');
      hint.textContent = known ? entry.hint : '';
      row.append(name, desc, hint);
      this.bestiaryList.appendChild(row);
    }
  }
}

// Бестиарий «Зазеркалья»: id — то, что пишет main при смерти существа.
const BESTIARY = [
  { id: 'card_guard', name: 'Картный Страж', desc: 'Часовой первого острова. Всего лишь развёрнутая карта с гневом.', hint: 'Блок [ПКМ] гасит выпад; свежий блок в момент удара — парирование.' },
  { id: 'patrol', name: 'Патруль Алого Двора', desc: 'Дуэт пешек Королевы. Маршируют по своим островам, чуют чужих.', hint: 'При Дворе 30+ не тронут первыми. Спина — ×1.5 урона (ветка Тени).' },
  { id: 'nemesis', name: 'Белый Кролик', desc: 'Появляется, когда Рассудок ниже 30. Крадёт время и нервные клетки.', hint: 'Ешьте, спите, грейтесь у очагов. Бегите или бейте навылет — он тонок.' },
  { id: 'boss_bog', name: 'Топяной Идол', desc: 'Сердце Колодца Забвения. Дышит спорами и не спешит.', hint: 'Держитесь боков: фронтальный взмах широк. Узкие коридоры вам в помощь.' },
  { id: 'boss_clock', name: 'Часовой Лик', desc: 'Страж Усыпальницы Шестерёнок, вечно опаздывающий на собственную смерть.', hint: 'После взвода — пауза в такт стрелке: бейте в щелчок.' },
  { id: 'boss_ash', name: 'Пепельный Рыцарь', desc: 'Пустые доспехи Пепельной Обители, заполненные долгом.', hint: 'Гроза Фронтира усиливает его — уходите под своды.' },
  { id: 'boss_crystal', name: 'Призматический Голем', desc: 'Исполин Хрустальных Зал: каждая грань — чужое воспоминание.', hint: 'Магия ослабляет грани быстрее стали. Держите дистанцию.' },
  { id: 'boss_queen', name: 'Королева Зеркал', desc: 'Пустая, Правдивая, Последняя. Та, кто держит эту партию.', hint: 'Или репутация 60+ и тайна — и партия кончится без крови.' },
];

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

// Цвета миникарты — константы модуля: ноль строковых аллокаций в кадре.
const MINIMAP_RING = 'rgba(89, 242, 214, 0.25)';
const MINIMAP_PLAYER = '#aef3c9';
const MINIMAP_ENEMY = '#ff4757';
const MINIMAP_NEMESIS = '#f4f0ff';
const MINIMAP_ALLY = '#b26bff';
const MINIMAP_CHEST = '#ffd166';
// ДЕТАЛИЗИРОВАННАЯ ТОПОГРАФИЯ. Приглушённые биомные тона земли +
// яркие пятна декораций и мостов: карта из «пятна» стала документом местности.
const MINIMAP_VOID = '#05030f';                    // бездна: чернильная пустота
const MINIMAP_BRIDGE = '#d4c2a3';                  // карты-мосты: кость/картон
const MINIMAP_LAND_WASTE = '#1a2e20';              // Пустоши: тёмная зелень
const MINIMAP_LAND_FOREST = '#2d1414';             // Лес: запёкшаяся кровь
const MINIMAP_LAND_CLOCK = '#2b2315';              // Часы: ржавый грунт
const MINIMAP_MUSHROOM = '#8a2be2';                // колонии мега-грибов: фиолет
const MINIMAP_TREE = '#8f1622';                    // деревья Леса: алый
const MINIMAP_GEAR = '#b08d48';                    // шестерни: латунь
const MINIMAP_VEIL = 'rgba(8, 6, 14, 0.24)';       // нейтральная тёмная вуаль

// П.2 ПОЖЕЛАНИЕ: цвета подписей локаций на радаре (тип → нить акцента).
const MINIMAP_POI_COLORS = {
  npc: '#aef3c9', shrine: '#c67aff', station: '#ffd166', altar: '#ff9ad2',
  dungeon: '#ff5a5a', camp: '#8ef0a0', landmark: '#e8c9ff',
};
// Сущности (враги/сундуки) видны только вблизи — радар не всевидящее око.
const MINIMAP_ENTITY_RANGE_SQ = 40 * 40;

// RGB-триплеты тех же радарных цветов для прямой записи в ImageData кэша.
// Считаются один раз при загрузке модуля — в кадре только чтение.
function rgbFromHex(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
const RGB_VOID = rgbFromHex(MINIMAP_VOID);
const RGB_BRIDGE = rgbFromHex(MINIMAP_BRIDGE);
const RGB_WASTE = rgbFromHex(MINIMAP_LAND_WASTE);
const RGB_FOREST = rgbFromHex(MINIMAP_LAND_FOREST);
const RGB_CLOCK = rgbFromHex(MINIMAP_LAND_CLOCK);
const RGB_MUSHROOM = rgbFromHex(MINIMAP_MUSHROOM);
const RGB_TREE = rgbFromHex(MINIMAP_TREE);
const RGB_GEAR = rgbFromHex(MINIMAP_GEAR);

// RPG: цвета второй тройки биомов (карта мира + миникарта).
const MINIMAP_LAND_CRYSTAL = '#35597c';
const MINIMAP_LAND_SWAMP = '#17301c';
const MINIMAP_LAND_ASH = '#2b272b';
const RGB_CRYSTAL = rgbFromHex(MINIMAP_LAND_CRYSTAL);
const RGB_SWAMP = rgbFromHex(MINIMAP_LAND_SWAMP);
const RGB_ASH = rgbFromHex(MINIMAP_LAND_ASH);
// Индекс = biomeId из TerrainSampler.getBiomeId. Порядок синхронен с
// BIOME_META (World.js): 0 пустоши, 1 лес, 2 часы, 3 кристалл, 4 болото, 5 пепел.
const MAP_BIOME_COLORS = [RGB_WASTE, RGB_FOREST, RGB_CLOCK, RGB_CRYSTAL, RGB_SWAMP, RGB_ASH];
const RGB_MAP_VOID = RGB_VOID;
const RGB_MAP_BRIDGE = RGB_BRIDGE;
