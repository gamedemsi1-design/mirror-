// FILE: src/NPC.js
// Здесь разделены два типа обитателей: физический EnemyNPC и статичный, но живо
// анимированный DialogueNPC. Стражник читает игрока через Cannon-es, а Скелет
// существует на границе мира и текста — его тело не обязано иметь коллайдер.

import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CollisionGroups } from './Engine.js';
import { NG, Difficulty } from './NGPlus.js';
import { Spring2 } from './Springs.js';

export class EnemyNPC {
  /**
   * RPG-РАСШИРЕНИЕ: variant — необязательный тюнинг для данжей/боссов/союзников:
   * { health, damage, speed, scale, tint: {cloth, armor, skin, rust},
   *   boss: true, tag: 'патруль'|'dungeon', ally: true }.
   */
  constructor(engine, { name = 'Безумный стражник', position = new THREE.Vector3(), onMessage = null, variant = null } = {}) {
    this.engine = engine;
    this.name = name;
    this.onMessage = onMessage;
    this.variant = variant ?? null;
    this.isAlly = variant?.ally === true;
    this.isBoss = variant?.boss === true;
    this.dungeonTag = variant?.tag ?? null; // лут/квесты различают «своих»
    // П.1 NG+: обычные враги нового круга живучее (союзники — нет, это щит игрока).
    this.maxHealth = Math.round((variant?.health ?? 72) * (variant?.ally ? 1 : NG.hpMult()));
    this.health = this.maxHealth;
    // П.1 NG+: и бьют больнее (скромно, чтобы круг оставался честным).
    // П.10: сверху ложится выбранная сложность Зазеркалья.
    this.baseDamage = Math.round((variant?.damage ?? 13) * (variant?.ally ? 1 : NG.dmgMult() * Difficulty.enemyDamage()));
    this.damageMultiplier = 1;
    this.baseRadius = 0.47;
    this.scaleFactor = 1;
    this.baseScale = variant?.scale ?? 1;   // визуальный масштаб (боссы крупнее)
    this.shrinkRemaining = 0;
    this.isAlive = true;
    this.isEnemy = true;
    // RPG: состояния статусов.
    this.bleedTime = 0;
    this.bleedDps = 0;
    this._bleedAccum = 0;
    this.wasProvoked = false;  // игрок ударил — пассивность по репутации слетает
    this.onKilled = null;      // main.js: дроп/квесты/ачивки
    this.allyTargetProvider = null; // main.js: ближайший живой враг для союзника
    // СТЕЛС (Этап 1): aggroRange теперь ДИНАМИЧЕСКИЙ (конус зрения, шум
    // спринта) и пересчитывается каждый кадр в prePhysics. Поле хранит
    // последнее значение — удобно для отладки из DevTools.
    this.aggroRange = 15.0;
    this.attackRange = 1.58;
    // ПЕРЕБАЛАНС NG+: враги нового круга ходят резвее (союзники — нет).
    this.moveSpeed = (variant?.speed ?? 2.65) * (this.isAlly ? 1 : NG.speedMult());
    // П.5: ШКАЛА ПОДОЗРЕНИЯ — замена мгновенному аггро. 0..1: копится, пока
    // игрок в поле зрения, тает, когда ушёл. При ≥1 врага будит тревога.
    this._suspicion = 0;
    this._suspicionPinged = false; // жёлтый «!» над головой — раз на эпизод
    this._pingMesh = null;
    this._pingLife = 0;
    // П.4: окно ДОБИВАНИЯ после удара-парирования (секунды; читает Player).
    this._strikeStunned = 0;

    // ПАТРУЛЬ: пост — точка спавна. Пока нет аггро, стражник бродит в
    // радиусе 10 м, меняя направление раз в 3-5 секунд.
    this.patrolCenter = { x: position.x, z: position.z };
    this._patrolTargetX = position.x;
    this._patrolTargetZ = position.z;
    this._patrolTimer = 0.5 + Math.random() * 2;
    this._alerted = false; // «увидел игрока»: аггро липкое, а не мерцающее
    // ОГЛУШЕНИЕ/ОТБРОС: пока > 0, ИИ не переписывает скорость. Без этого
    // жёсткий сеттер скорости (Шаг 1) съедал бы отброс финишера/парирования
    // за один кадр — тело летело бы 16 мс вместо полуметра.
    this.staggerTime = 0;
    this.yaw = Math.PI;
    this.walkPhase = 0;
    this.attackTimeline = 0;
    this.attackCooldown = 0.6;
    this.attackLanded = false;
    this.damageFlash = 0;
    this.deathTime = 0;
    this.desiredSpeed = 0;
    this._visualMaterials = [];

    // П.11: ФАЗЫ БОССА. Пороги 66%/33% HP меняют темп боя; со 2-й фазы у
    // босса есть «яростный рывок» с красным кольцом-телеграфом; 3-я фаза
    // зовёт прислужников (колбэк onPhaseChange навешивает DungeonSystem).
    this._bossPhase = 1;
    this._bossSpeedMult = 1;
    this._bossCooldownMult = 1;
    this._rageCooldown = 6;
    this._rageTelegraph = 0;
    this._rageDashTimer = 0;
    this._rageHitDone = false;
    this._rageDX = 0;
    this._rageDZ = 0;
    this._rageRing = null;
    this.onPhaseChange = null;

    this.body = new CANNON.Body({
      mass: 7,
      // ШАГ 1 (Этап 1.5): материал «player» — контактная пара player<->stone
      // имеет НУЛЕВОЕ трение (настроено в Engine). Жёсткий сеттер скорости
      // больше не борется с контактным трением о рельеф: ходьба гарантирована.
      // Скатывание со склонов лечится анти-гравитацией при простое (ниже).
      material: engine.physicsMaterials.player,
      position: new CANNON.Vec3(position.x, position.y, position.z),
      linearDamping: 0.58,
      angularDamping: 1,
      fixedRotation: true,
      collisionFilterGroup: CollisionGroups.ENEMY,
      collisionFilterMask: CollisionGroups.WORLD | CollisionGroups.PLAYER,
      allowSleep: false,
    });
    this.collider = new CANNON.Sphere(this.baseRadius);
    this.body.addShape(this.collider);
    this.body.updateMassProperties();
    this.engine.physicsWorld.addBody(this.body);

    this.root = this._createGuardVisual(this.variant);
    this.root.name = this.name;
    if (this.baseScale !== 1) this.root.scale.setScalar(this.baseScale);
    this.engine.scene.add(this.root);
    this._syncVisualFromBody();
  }

  get currentDamage() {
    return Math.max(2, Math.round(this.baseDamage * this.damageMultiplier));
  }

  get position() {
    return this.body.position;
  }

  get hitPosition() {
    return new THREE.Vector3(this.body.position.x, this.body.position.y + 0.45 * this.scaleFactor, this.body.position.z);
  }

  prePhysics(delta, player) {
    if (!this.isAlive || player.isDead) return;

    this.attackCooldown = Math.max(0, this.attackCooldown - delta);
    // П.4: окно добивания после встречного удара тает по боевым секундам.
    this._strikeStunned = Math.max(0, this._strikeStunned - delta);

    // RPG: КРОВАВЫЙ ЯД (выбор игрока у Осколка Желания): периодический урон.
    if (this.bleedTime > 0) {
      this.bleedTime -= delta;
      this._bleedAccum += delta;
      if (this._bleedAccum >= 0.5) {
        this._bleedAccum = 0;
        this.takeDamage(Math.max(1, Math.round(this.bleedDps * 0.5)), 'кровавый яд');
      }
    }

    // П.11: АКТИВНЫЙ ЯРОСТНЫЙ РЫВОК — тело летит (staggerTime держит ИИ
    // молчащим), здесь лишь проверяем контакт с игроком.
    if (this._rageDashTimer > 0) {
      this._rageDashTimer -= delta;
      if (!this._rageHitDone) {
        const cdx = player.body.position.x - this.body.position.x;
        const cdz = player.body.position.z - this.body.position.z;
        if (Math.hypot(cdx, cdz) < 2.1) {
          this._rageHitDone = true;
          player.takeDamage(this.currentDamage, this.name, this.body.position);
        }
      }
      if (this._rageDashTimer <= 0) this._removeRageRing();
    }

    // RPG: СОЮЗНИК (призыв Осколков) — воюет с ближайшим живым врагом.
    if (this.isAlly) {
      this._allyPhysics(delta, player);
      return;
    }

    // СТАН/ОТБРОС: физика владеет телом. Никаких записей в velocity —
    // Cannon сам довезёт стражника туда, куда его отбросили.
    // КРИТИЧНО: вернуть боевое демпфирование! Отброс почти всегда прилетает
    // в стоячего стражника (damping 0.99 из тормоза) — без сброса солвер
    // умножил бы скорость нокбэка на ~0.01^dt и финишер перестал бы швырять.
    if (this.staggerTime > 0) {
      this.staggerTime -= delta;
      this.body.linearDamping = 0.58;
      this.desiredSpeed = 0;
      return;
    }

    const dx = player.body.position.x - this.body.position.x;
    const dz = player.body.position.z - this.body.position.z;
    const distance = Math.hypot(dx, dz);

    // === СТЕЛС: КОНУС ЗРЕНИЯ ===
    // Взгляд стражника в мире: forward = (-sin(yaw), -cos(yaw)).
    // dot > 0 — игрок в передней полусфере (видно за 15 м);
    // dot <= 0 — игрок за спиной: слышно лишь за 4 м, но спринт шумит — 8 м.
    let dot = 1;
    if (distance > 0.001) {
      dot = (-Math.sin(this.yaw) * dx - Math.cos(this.yaw) * dz) / distance;
    }
    const playerIsNoisy = player._isSprinting === true;
    // RPG: погода резёт видимость (rain/fog), ночь наоборот — читается из
    // player.perceptionFactor (его ставит main.js из World.updateAtmosphere).
    const perception = player.perceptionFactor ?? 1;
    this.aggroRange = (dot > 0 ? 15.0 : (playerIsNoisy ? 8.0 : 4.0)) * perception;

    // RPG: стелс Тени [X] и репутационный мир (Красный Двор >= 30)
    // отключают начальное аггро; удар игрока (wasProvoked) снимает оба щита.
    const stealthy = player.stealthTimer > 0;
    const repPeace = !this.isBoss && !this.dungeonTag && !this.wasProvoked
      && (player.gameState?.reputation?.crimsonCourt ?? 0) >= 30;

    // П.5: ШКАЛА ПОДОЗРЕНИЯ вместо мгновенного аггро. Взгляд на игрока лишь
    // КОПИТ подозрение (в упор ~0.6 с, на краю видимости ~1.8 с); ушёл из
    // вида — подозрение оттаивает. Честную мгновенную тревогу вызывают
    // только замок цели [TAB] и боль (takeDamage сам ставит шкалу в 1).
    // Аггро ЛИПКОЕ: заметив игрока, стражник не «слепнет», стоит зайти за
    // спину. След теряется только на дистанции 24 м или в Тени.
    if (!this._alerted && !stealthy && !repPeace && (distance < this.aggroRange || player.target === this)) {
      if (player.target === this || this._suspicion >= 1) {
        this._alerted = true;
        this._suspicion = 0;
        // СТЕЛС ПРОВАЛЕН — читаемый фидбек: стражник ПОДПРЫГИВАЕТ от
        // неожиданности + резкий звон. Гвард против «вечного батута»:
        // прыгаем только если тело не летит вверх.
        this.body.wakeUp();
        if (this.body.velocity.y < 0.5) this.body.velocity.y = 4.5;
        // П.4: звон тревоги звучит ИЗ ТОЧКИ стражника.
        player.audio?.playHit(1.5, this.body.position);
        if (this.onMessage) this.onMessage(`${this.name} заметил тебя!`, 'hurt');
      } else {
        // Зародыш тревоги: враг топчется и всматривается — шанс уйти тихо,
        // или решить вопрос ударом из Тени (п.5, Player.js ×3).
        this._suspicion = Math.min(1, this._suspicion
          + delta * (0.55 + (1 - Math.min(1, distance / Math.max(1, this.aggroRange))) * 1.6));
        if (this._suspicion > 0.45) {
          this.yaw = approachAngle(this.yaw, Math.atan2(-dx, -dz), delta * 3.4);
          this.body.wakeUp();
          this.body.linearDamping = 0.99;
          this.body.velocity.x = 0;
          this.body.velocity.z = 0;
          this.desiredSpeed = 0;
          this._spawnSuspicionPing();
          return; // обход поста пропущен: вся тара — во взгляде
        }
      }
    } else if (this._alerted && (distance > 24 || stealthy)) {
      this._alerted = false;
    } else if (!this._alerted) {
      // Вида нет — подозрение остывает; совсем остыло — «!» готов снова.
      this._suspicion = Math.max(0, this._suspicion - delta * 0.55);
      if (this._suspicion < 0.08) this._suspicionPinged = false;
    }

    if (!this._alerted) {
      // === ПАТРУЛЬ: медленный обход поста (Zero-GC: только числа-поля) ===
      this._patrolTimer -= delta;
      if (this._patrolTimer <= 0) {
        this._patrolTimer = 2 + Math.random() * 4; // смена направления раз в 2-6 с
        const wanderAngle = Math.random() * Math.PI * 2;
        // ШАГ 2: зона обхода расширена до 25 м — часовой реально ХОДИТ по
        // острову, а не топчется на пятачке.
        // БАГ-ФИКС №16: постовые на карточных мостах получают узкий радиус
        // через this.patrolRadius (ставит main при спавне Картового Стража) —
        // иначе бродяга 25 м НЕИЗБЕЖНО шагал с плиты моста в бездну.
        const wanderRadius = Math.random() * (this.patrolRadius ?? 25);
        this._patrolTargetX = this.patrolCenter.x + Math.cos(wanderAngle) * wanderRadius;
        this._patrolTargetZ = this.patrolCenter.z + Math.sin(wanderAngle) * wanderRadius;
      }
      const toTargetX = this._patrolTargetX - this.body.position.x;
      const toTargetZ = this._patrolTargetZ - this.body.position.z;
      const toTargetDistance = Math.hypot(toTargetX, toTargetZ);
      if (toTargetDistance > 0.8) {
        this.yaw = approachAngle(this.yaw, Math.atan2(-toTargetX, -toTargetZ), delta * 2.2);
        // ШАГ 1: ЖЁСТКАЯ скорость вместо steer. На патрульных 1.0 м/с
        // разгон-через-приращения проигрывал контактному трению о рельеф:
        // стражник «шёл» в нуле. Прямая запись в velocity непобедима.
        // Y не трогаем — гравитация и склоны остаются настоящими.
        this.body.wakeUp();
        // Движение: штатное демпфирование (тормозное 0.99 снимается).
        this.body.linearDamping = 0.58;
        // ШАГ 2: патруль ускорен до 2.2 м/с — обход читается с любой дистанции.
        this.body.velocity.x = (toTargetX / toTargetDistance) * 2.2;
        this.body.velocity.z = (toTargetZ / toTargetDistance) * 2.2;
        this.desiredSpeed = 2.2; // бодрый шаг — анимация ног работает
      } else {
        this.body.wakeUp();
        // ТОРМОЗ БЕЗ ХАКОВ: демпфирование 0.99 — штатный механизм Cannon.
        // + тот же анти-«прыгун», что у игрока: вертикальный выброс солвера
        // вдоль наклонной нормали гасится, часовой не скачет на посту.
        this.body.linearDamping = 0.99;
        this.body.velocity.set(0, 0, 0); // все 3 оси: см. анти-«прыгун» игрока
        this.desiredSpeed = 0;
      }
      return;
    }

    // === П.11: ФАЗЫ БОССА (только в бою: незамеченный босс стоит на месте) ===
    if (this.isBoss) {
      const hpFrac = this.health / Math.max(1, this.maxHealth);
      const phase = hpFrac > 0.66 ? 1 : hpFrac > 0.33 ? 2 : 3;
      if (phase !== this._bossPhase) {
        this._bossPhase = phase;
        this._bossSpeedMult = phase === 2 ? 1.16 : 1.3;
        this._bossCooldownMult = phase === 2 ? 0.85 : 0.7;
        this.damageMultiplier = phase === 2 ? 1.1 : 1.25;
        player.audio?.playThunder?.();
        if (this.onMessage) {
          this.onMessage(phase === 2
            ? `${this.name} входит в раж — удары учащаются!`
            : `${this.name} обезумел от боли — берегись рывка!`, 'hurt');
        }
        if (this.onPhaseChange) this.onPhaseChange(phase);
      }

      // Телеграф: стоим столбом, кольцо под ногами разгорается — потом рывок.
      if (this._rageTelegraph > 0) {
        this._rageTelegraph -= delta;
        this.body.wakeUp();
        this.body.linearDamping = 0.99;
        this.body.velocity.x = 0;
        this.body.velocity.z = 0;
        this._updateRageRing();
        this.desiredSpeed = 0;
        if (this._rageTelegraph <= 0) {
          this.body.linearDamping = 0.2;
          this.body.velocity.x = this._rageDX * 17;
          this.body.velocity.z = this._rageDZ * 17;
          // ИИ не переписывает скорость, пока летит (тот же приём, что у
          // отброса финишера): staggerTime + таймер рывка наверху prePhysics.
          this.staggerTime = 0.5;
          this._rageDashTimer = 0.6;
          this._rageHitDone = false;
          player.audio?.playDash?.(0.8);
        }
        return;
      }

      this._rageCooldown -= delta;
      if (this._bossPhase >= 2 && this._rageCooldown <= 0 && distance > 3.2 && distance < 15) {
        this._rageCooldown = this._bossPhase === 2 ? 8.5 : 6.0;
        this._rageTelegraph = 0.7;
        const len = Math.max(distance, 0.001);
        this._rageDX = dx / len;
        this._rageDZ = dz / len;
        this._spawnRageRing();
        player.audio?.playSwing?.(0.55);
        return;
      }
    }

    const desiredYaw = Math.atan2(-dx, -dz);
    this.yaw = approachAngle(this.yaw, desiredYaw, delta * 4.8);

    if (distance > this.attackRange) {
      const directionX = dx / Math.max(distance, 0.001);
      const directionZ = dz / Math.max(distance, 0.001);
      // Маленький стражник не только слабее — он и заметно медленнее, словно
      // его сапоги всё ещё рассчитаны на прежнее огромное тело.
      // П.11: фаза босса подкручивает темп погони (_bossSpeedMult).
      const speed = this.moveSpeed * (this.scaleFactor < 1 ? 0.73 : 1) * this._bossSpeedMult;
      // ШАГ 1: жёсткая скорость и в погоне — темп преследования стабилен
      // на любом склоне и любом контактном материале.
      this.body.wakeUp();
      this.body.linearDamping = 0.58; // погоня — боевое демпфирование
      this.body.velocity.x = directionX * speed;
      this.body.velocity.z = directionZ * speed;
      this.desiredSpeed = speed;
    } else {
      this.body.wakeUp();
      // Боевая стойка: тот же тормоз-демпфирование — рубящий стражник
      // не «уезжает» от игрока по склону во время замаха.
      // ВАЖНО: клампим вертикальный выброс солвера ТОЛЬКО когда стражник не
      // в прыжке тревоги (vy=4.5 от стелс-фидбека должен прожить свой полёт).
      this.body.linearDamping = 0.99;
      this.body.velocity.x = 0;
      this.body.velocity.z = 0;
      // Все 3 оси в ноль (анти-«вкапывание» на склоне), НО прыжок тревоги
      // (vy=4.5 от стелс-фидбека) должен дожить свой полёт.
      if (this.body.velocity.y < 4.0) this.body.velocity.y = 0;
      this.desiredSpeed = 0;
      if (this.attackCooldown <= 0 && this.attackTimeline <= 0) {
        this.attackTimeline = 0.52;
        // П.11: фаза босса ускоряет каденс (_bossCooldownMult).
        this.attackCooldown = (this.scaleFactor < 1 ? 1.75 : 1.34) * this._bossCooldownMult;
        this.attackLanded = false;
      }
    }
  }

  /** П.11: красное кольцо-телеграф яростного рывка (рождение/рост/уборка). */
  _spawnRageRing() {
    this._removeRageRing();
    const geometry = new THREE.RingGeometry(0.62, 1.0, 28);
    const material = new THREE.MeshBasicMaterial({
      color: 0xff2a1a, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(geometry, material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(this.body.position.x, this.body.position.y + 0.07, this.body.position.z);
    ring.scale.setScalar(0.4);
    this.engine.scene.add(ring);
    this._rageRing = ring;
  }

  _updateRageRing() {
    if (!this._rageRing) return;
    this._rageRing.position.set(this.body.position.x, this.body.position.y + 0.07, this.body.position.z);
    const grow = Math.min(1, 1 - this._rageTelegraph / 0.7);
    this._rageRing.scale.setScalar(0.4 + grow * 2.6);
    this._rageRing.material.opacity = 0.45 + grow * 0.5;
  }

  _removeRageRing() {
    if (!this._rageRing) return;
    this.engine.scene.remove(this._rageRing);
    this._rageRing.geometry?.dispose();
    this._rageRing.material?.dispose();
    this._rageRing = null;
  }

  postPhysics(delta, player) {
    if (!this.isAlive) {
      this.deathTime += delta;
      this.root.rotation.z = Math.min(1.35, this.deathTime * 2.5);
      this.root.position.y = Math.max(-0.35, this.root.position.y - delta * 0.18);
      return;
    }

    this._syncVisualFromBody();
    this._updateShrink(delta);
    if (this.isAlly) this._updateAllyAnimation(delta);
    else this._updateAnimation(delta, player);
    this._updateDamageFlash(delta);
    this._updateSuspicionPing(delta); // п.5: «!» над всматривающимся врагом
  }

  /**
   * RPG: логика союзника в prePhysics. Движется к ближайшему живому врагу
   * игрока (из allyTargetProvider) или, если врагов нет, следует за игроком.
   * Урон наносит в _updateAllyAnimation (postPhysics), как обычный враг.
   */
  _allyPhysics(delta, player) {
    if (this.staggerTime > 0) {
      this.staggerTime -= delta;
      this.body.linearDamping = 0.58;
      this.desiredSpeed = 0;
      return;
    }

    const target = this.allyTargetProvider?.() ?? null;
    this._allyVictim = target;

    // Без врага — стоять в 2.5 м позади игрока.
    const anchorX = target ? target.body.position.x : player.body.position.x;
    const anchorZ = target ? target.body.position.z : player.body.position.z;
    const dx = anchorX - this.body.position.x;
    const dz = anchorZ - this.body.position.z;
    const distance = Math.hypot(dx, dz);
    const engageDistance = target ? this.attackRange : 2.5;

    this.yaw = approachAngle(this.yaw, Math.atan2(-dx, -dz), delta * 5);
    if (distance > engageDistance) {
      const speed = this.moveSpeed * 1.35;
      this.body.wakeUp();
      this.body.linearDamping = 0.58;
      this.body.velocity.x = (dx / Math.max(distance, 0.001)) * speed;
      this.body.velocity.z = (dz / Math.max(distance, 0.001)) * speed;
      this.desiredSpeed = speed;
    } else {
      this.body.velocity.x = 0;
      this.body.velocity.z = 0;
      this.desiredSpeed = 0;
      if (target && this.attackCooldown <= 0 && this.attackTimeline <= 0) {
        this.attackTimeline = 0.52;
        this.attackCooldown = 1.1;
        this.attackLanded = false;
      }
    }
  }

  /** RPG: союзник бьёт врага игрока той же рубящей анимацией. */
  _updateAllyAnimation(delta) {
    const moving = this.desiredSpeed > 0.1 && this.attackTimeline <= 0;
    this.walkPhase += delta * (moving ? 8 : 2.2);
    const stride = moving ? Math.sin(this.walkPhase) * 0.52 : Math.sin(this.walkPhase) * 0.04;
    this.leftLeg.rotation.x = stride;
    this.rightLeg.rotation.x = -stride;
    this.leftArm.rotation.x = -stride * 0.55;

    if (this.attackTimeline > 0) {
      this.attackTimeline = Math.max(0, this.attackTimeline - delta);
      const progress = 1 - this.attackTimeline / 0.52;
      this.weaponArm.rotation.x = -0.35 - Math.sin(progress * Math.PI) * 1.7;
      this.weaponArm.rotation.z = 0.16 + Math.sin(progress * Math.PI) * 0.55;
      const victim = this._allyVictim;
      if (!this.attackLanded && progress >= 0.44 && victim?.isAlive) {
        this.attackLanded = true;
        const dx = victim.body.position.x - this.body.position.x;
        const dz = victim.body.position.z - this.body.position.z;
        if (Math.hypot(dx, dz) < this.attackRange + 0.6) {
          victim.takeDamage(this.currentDamage, this.name);
        }
      }
      if (this.attackTimeline === 0) this.weaponArm.rotation.set(-0.2, 0, 0.12);
    } else {
      this.weaponArm.rotation.x = damp(this.weaponArm.rotation.x, -0.2, 12, delta);
      this.weaponArm.rotation.z = damp(this.weaponArm.rotation.z, 0.12, 12, delta);
    }
  }

  /**
   * СПРИНТ 2: options.isFinisher — третий удар комбо игрока.
   * options.attackerX/attackerZ — откуда прилетело (для направления отброса).
   */
  takeDamage(amount, source = 'клинок', options = null) {
    if (!this.isAlive) return { applied: 0, died: false };
    const applied = Math.max(1, Math.round(amount));
    this.health = Math.max(0, this.health - applied);
    this.damageFlash = 0.14;
    // RPG: любой удар по пассивному патрулю — повод разорвать перемирие.
    this.wasProvoked = true;
    // П.5: боль будит мгновенно — шкала подозрения в полной мере.
    this._suspicion = 1;
    // RPG: КРОВАВЫЙ ЯД игрока — накладываемое кровотечение.
    if (options?.bleed) {
      this.bleedTime = Math.max(this.bleedTime, options.bleedTime ?? 5);
      this.bleedDps = options.bleedDps ?? 4;
    }

    // ШАГ 5.1: ФИНИШЕР и ТЯЖЁЛАЯ АТАКА — вспышка боли и отброс ОТ игрока.
    // Скорость пишем прямо в body.velocity: Cannon сам съест её трением и
    // столкновениями, а fixedRotation не даст стражнику закувыркаться.
    // (options.ignoresBlock зарезервирован: у рядовых врагов блока пока нет,
    // но заряженная атака игрока обязана пробивать его у будущих элит.)
    if (options && (options.isFinisher || options.isHeavy)) {
      this.damageFlash = 0.45; // «сильный hurtFlash» — материалы горят дольше
      const pushX = this.body.position.x - (options.attackerX ?? this.body.position.x);
      const pushZ = this.body.position.z - (options.attackerZ ?? this.body.position.z);
      const pushLength = Math.max(0.001, Math.hypot(pushX, pushZ));
      // Тяжёлая атака швыряет ЗНАЧИТЕЛЬНО дальше финишера; уменьшенный
      // заклинанием враг легче — летит ещё дальше.
      const baseForce = options.isHeavy ? 15 : 9.5;
      const force = this.scaleFactor < 1 ? baseForce * 1.35 : baseForce;
      this.body.velocity.x = (pushX / pushLength) * force;
      this.body.velocity.z = (pushZ / pushLength) * force;
      this.body.velocity.y = Math.max(this.body.velocity.y, options.isHeavy ? 4.6 : 3.4);
      // Отброс срывает начатый замах: враг занят полётом.
      this.attackTimeline = 0;
      this.attackCooldown = Math.max(this.attackCooldown, options.isHeavy ? 1.2 : 0.9);
      // Пока летит — ИИ не переписывает скорость (см. staggerTime в prePhysics).
      this.staggerTime = options.isHeavy ? 0.6 : 0.5;
      this.body.wakeUp();
    }

    if (this.health <= 0) {
      this._die();
      return { applied, died: true };
    }

    if (this.onMessage) this.onMessage(`${this.name}: -${applied} (${source})`, 'hurt');
    return { applied, died: false };
  }

  /**
   * П.4: УДАР-ПАРИРОВАНИЕ — игрок встретил наш замах своим взмахом.
   * Замах сорван, враг оглушён и открыт добиваниям ×2 (окно _strikeStunned
   * читает Player). Боссы упрямы: их станет ровно вдвое слабее.
   */
  applyStrikeParry() {
    if (!this.isAlive) return;
    const stun = this.isBoss ? 0.55 : 1.15;
    this.attackTimeline = 0;
    this.attackLanded = false;
    this.attackCooldown = Math.max(this.attackCooldown, this.isBoss ? 1.0 : 1.7);
    this.staggerTime = Math.max(this.staggerTime, stun);
    this._strikeStunned = stun;
    this.damageFlash = 0.5;
    this.body.wakeUp();
    if (this.onMessage) this.onMessage(`${this.name} оглушён встречным ударом!`, 'arcane');
  }

  /** П.5: янтарный «!» над врагом, который вот-вот поднимет тревогу. */
  _spawnSuspicionPing() {
    if (this._suspicionPinged || this._pingMesh) return;
    this._suspicionPinged = true;
    const mesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.42, 4),
      new THREE.MeshBasicMaterial({
        color: 0xffe066, transparent: true, opacity: 0.95, fog: false,
      }),
    );
    mesh.rotation.x = Math.PI; // остриём вниз — читается как «!»
    mesh.position.set(
      this.body.position.x,
      this.body.position.y + 2.5 * this.scaleFactor,
      this.body.position.z,
    );
    this.engine.scene.add(mesh);
    this._pingMesh = mesh;
    this._pingLife = 1.0;
  }

  /** П.5: жизнь знака «!» — вращение, затухание, уборка. */
  _updateSuspicionPing(delta) {
    if (!this._pingMesh) return;
    this._pingLife -= delta;
    this._pingMesh.rotation.y += delta * 5;
    this._pingMesh.position.set(
      this.body.position.x,
      this._pingMesh.position.y + delta * 0.5,
      this.body.position.z,
    );
    this._pingMesh.material.opacity = Math.max(0, this._pingLife);
    if (this._pingLife <= 0 || this._alerted) {
      this._removePing();
    }
  }

  _removePing() {
    if (!this._pingMesh) return;
    this.engine.scene.remove(this._pingMesh);
    this._pingMesh.geometry?.dispose();
    this._pingMesh.material?.dispose();
    this._pingMesh = null;
  }

  applyShrink(duration = 12) {
    if (!this.isAlive) return false;
    const wasAlreadySmall = this.shrinkRemaining > 0;
    this.shrinkRemaining = duration;
    this.scaleFactor = 1 / 3;
    this.damageMultiplier = 1 / 3;
    this.root.scale.setScalar(this.baseScale / 3);
    this.damageFlash = 0.35;
    if (this.onMessage) {
      this.onMessage(
        wasAlreadySmall
          ? 'Сгусток снова стянул плоть стражника.'
          : 'Безумный стражник сжался втрое. Его удар ослаб.',
        'arcane',
      );
    }
    return true;
  }

  /**
   * Полная утилизация NPC при выгрузке (деспавн по дистанции или уборка трупа).
   * ВАЖНО: _die() уже удаляет тело из physicsWorld — удаляем его здесь только
   * если NPC ещё жив, иначе cannon-es получит двойной removeBody.
   * Материалы у каждого NPC свои (_makeTrackedMaterial), поэтому их обязательно
   * dispose'ить — иначе стриминг патрулей утекает по GPU-программам.
   */
  dispose() {
    if (this.isAlive) this.engine.physicsWorld.removeBody(this.body);
    this.isAlive = false;
    this._removeRageRing();
    this._removePing(); // п.5
    this.engine.scene.remove(this.root);
    this.root.traverse((object) => {
      object.geometry?.dispose();
      if (object.material) {
        object.material.map?.dispose(); // пиксельная тень
        object.material.dispose();
      }
    });
    this._visualMaterials.length = 0;
  }

  _steerVelocity(targetX, targetZ, delta, acceleration) {
    // ФИКС СНА (Шаг 1): будим тело ПЕРЕД записью скорости. Патрульный шаг
    // (1.0 м/с) — ниже sleepSpeedLimit, и уснувшее тело молча игнорирует
    // velocity: стражник «прилипал к посту». Тело создано с allowSleep: false,
    // но wakeUp() — это O(1)-страховка от любого пути в спячку (внешний
    // sleep(), смена конфига, поведение будущих версий cannon-es).
    this.body.wakeUp();
    const maxChange = acceleration * delta;
    this.body.velocity.x += clamp(targetX - this.body.velocity.x, -maxChange, maxChange);
    this.body.velocity.z += clamp(targetZ - this.body.velocity.z, -maxChange, maxChange);
  }

  _updateShrink(delta) {
    if (this.shrinkRemaining <= 0) return;
    this.shrinkRemaining -= delta;
    if (this.shrinkRemaining <= 0) {
      this.shrinkRemaining = 0;
      this.scaleFactor = 1;
      this.damageMultiplier = 1;
      this.root.scale.setScalar(this.baseScale);
      if (this.onMessage) this.onMessage('Стражник с хрустом вернул украденный размер.', 'hurt');
    }
  }

  _updateAnimation(delta, player) {
    const moving = this.desiredSpeed > 0.1 && this.attackTimeline <= 0;
    this.walkPhase += delta * (moving ? 8 : 2.2);
    const stride = moving ? Math.sin(this.walkPhase) * 0.52 : Math.sin(this.walkPhase) * 0.04;
    this.leftLeg.rotation.x = stride;
    this.rightLeg.rotation.x = -stride;
    this.leftArm.rotation.x = -stride * 0.55;

    if (this.attackTimeline > 0) {
      const previous = this.attackTimeline;
      this.attackTimeline = Math.max(0, this.attackTimeline - delta);
      const progress = 1 - this.attackTimeline / 0.52;
      // Один широкий рубящий жест, нарочито угловатый: это и animation, и
      // момент, в который AI действительно наносит урон.
      this.weaponArm.rotation.x = -0.35 - Math.sin(progress * Math.PI) * 1.7;
      this.weaponArm.rotation.z = 0.16 + Math.sin(progress * Math.PI) * 0.55;
      if (!this.attackLanded && progress >= 0.44) {
        this.attackLanded = true;
        const dx = player.body.position.x - this.body.position.x;
        const dz = player.body.position.z - this.body.position.z;
        if (Math.hypot(dx, dz) < this.attackRange + 0.42) {
          // СПРИНТ 2: передаём свою позицию — блок игрока проверяет «спереди ли».
          const result = player.takeDamage(this.currentDamage, this.name, this.body.position);
          // ШАГ 5.2: удар пришёлся в поднятый блок — МИКРО-ОГЛУШЕНИЕ.
          // Замах обнуляется, следующая атака не раньше чем через секунду:
          // у игрока появляется честное окно для контр-комбо.
          if (result && result.blocked) {
            const backLength = Math.max(0.001, Math.hypot(dx, dz));
            if (result.perfectParry) {
              // === ИДЕАЛЬНОЕ ПАРИРОВАНИЕ: огромное оглушение ===
              // 2.5 с беспомощности — окно на полное комбо с финишером.
              this.attackTimeline = 0;
              this.attackCooldown = 2.5;
              this.damageFlash = 0.5;
              this.weaponArm.rotation.set(-0.2, 0, 0.12);
              // Сильный отброс назад + подброс: стражника «уносит» от щита.
              this.body.velocity.x = -(dx / backLength) * 7.0;
              this.body.velocity.z = -(dz / backLength) * 7.0;
              this.body.velocity.y = Math.max(this.body.velocity.y, 2.6);
              this.staggerTime = 0.9; // отброс парирования живёт, ИИ молчит
              // RPG: навык «Отражение» — парирование возвращает урон врагу.
              if (result.parryDamage) this.takeDamage(result.parryDamage, 'отражение клинка');
              if (this.onMessage) this.onMessage(`${this.name} отброшен идеальным парированием!`, 'arcane');
            } else {
              // Обычный блок: микро-оглушение (без изменений).
              this.attackTimeline = 0;
              this.attackCooldown = 1.0;
              this.damageFlash = 0.12; // короткая вспышка: видно, что отдача прошла
              this.weaponArm.rotation.set(-0.2, 0, 0.12); // рука отскочила в стойку
              this.body.velocity.x = -(dx / backLength) * 2.6;
              this.body.velocity.z = -(dz / backLength) * 2.6;
              this.staggerTime = 0.25; // короткая отдача от обычного блока
            }
          }
        }
      }
      if (previous > 0 && this.attackTimeline === 0) {
        this.weaponArm.rotation.set(-0.2, 0, 0.12);
      }
    } else {
      this.weaponArm.rotation.x = damp(this.weaponArm.rotation.x, -0.2, 12, delta);
      this.weaponArm.rotation.z = damp(this.weaponArm.rotation.z, 0.12, 12, delta);
    }
  }

  _updateDamageFlash(delta) {
    this.damageFlash = Math.max(0, this.damageFlash - delta);
    for (const material of this._visualMaterials) {
      if (this.damageFlash > 0) {
        material.color.setRGB(1, 0.35, 0.7);
      } else {
        material.color.copy(material.userData.baseColor);
      }
    }
  }

  _die() {
    this.isAlive = false;
    this.bleedTime = 0;
    this.body.velocity.set(0, 0, 0);
    this._removeRageRing();
    this._removePing(); // п.5: у мёртвого нет подозрений
    this.engine.physicsWorld.removeBody(this.body);
    this.root.scale.setScalar(this.baseScale);
    if (this.onMessage) this.onMessage('Безумный стражник пал, всё ещё улыбаясь под шлемом.', 'arcane');
    // RPG: хук смерти — дроп ресурсов, квесты, ачивки (main.js).
    this.onKilled?.(this);
  }

  _syncVisualFromBody() {
    this.root.position.set(
      this.body.position.x,
      this.body.position.y - this.baseRadius,
      this.body.position.z,
    );
    this.root.rotation.y = this.yaw;
    if (this.shadow) {
      const air = clamp(1 - Math.max(0, this.body.position.y - this.baseRadius) * 0.75, 0.4, 1);
      this.shadow.scale.set(air, air, air);
      this.shadow.material.opacity = 0.28 * air;
    }
  }

  _createGuardVisual(variant = null) {
    const root = new THREE.Group();
    const tint = variant?.tint ?? {};
    const cloth = this._makeTrackedMaterial(tint.cloth ?? 0x51345f);
    const armor = this._makeTrackedMaterial(tint.armor ?? 0x627a80);
    const skin = this._makeTrackedMaterial(tint.skin ?? 0xbca992);
    const rust = this._makeTrackedMaterial(tint.rust ?? 0x764640);
    const eye = new THREE.MeshBasicMaterial({ color: tint.eye ?? 0xc6fb79 });

    const shadowTexture = this.engine.createPixelTexture(12, 12, (ctx) => {
      ctx.clearRect(0, 0, 12, 12);
      for (let y = 2; y < 10; y += 1) {
        for (let x = 1; x < 11; x += 1) {
          const dx = (x - 5.5) / 5;
          const dy = (y - 5.5) / 3.1;
          if (dx * dx + dy * dy < 1) {
            ctx.fillStyle = (x + y) % 2 ? 'rgba(10, 2, 14, 0.48)' : 'rgba(10, 2, 14, 0.3)';
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    });
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45, 0.82),
      new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    root.add(this.shadow);

    const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.18, 5), cloth);
    cloak.position.y = 0.64;
    cloak.rotation.y = Math.PI / 5;
    root.add(cloak);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.65, 0.38), armor);
    torso.position.y = 1.15;
    root.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.29, 6, 5), skin);
    head.position.y = 1.7;
    root.add(head);
    const helmet = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.34, 6), armor);
    helmet.position.y = 1.93;
    root.add(helmet);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.08), rust);
    visor.position.set(0, 1.72, -0.25);
    root.add(visor);

    for (const x of [-0.1, 0.1]) {
      const glowEye = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.045, 0.03), eye);
      glowEye.position.set(x, 1.71, -0.295);
      root.add(glowEye);
    }

    this.leftLeg = new THREE.Group();
    this.rightLeg = new THREE.Group();
    this.leftLeg.position.set(-0.2, 0.64, 0);
    this.rightLeg.position.set(0.2, 0.64, 0);
    const leftBoot = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.68, 0.26), rust);
    leftBoot.position.y = -0.34;
    const rightBoot = leftBoot.clone();
    this.leftLeg.add(leftBoot);
    this.rightLeg.add(rightBoot);
    root.add(this.leftLeg, this.rightLeg);

    this.leftArm = new THREE.Group();
    this.leftArm.position.set(-0.49, 1.4, 0);
    const leftArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.67, 0.2), cloth);
    leftArmMesh.position.y = -0.3;
    this.leftArm.add(leftArmMesh);
    root.add(this.leftArm);

    this.weaponArm = new THREE.Group();
    this.weaponArm.position.set(0.49, 1.42, 0);
    this.weaponArm.rotation.set(-0.2, 0, 0.12);
    const rightArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.21), armor);
    rightArmMesh.position.y = -0.3;
    this.weaponArm.add(rightArmMesh);
    const cleaver = new THREE.Group();
    cleaver.position.set(0.02, -0.67, -0.06);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.65, 5), rust);
    handle.rotation.z = Math.PI / 2;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.05), armor);
    blade.position.x = 0.37;
    cleaver.add(handle, blade);
    this.weaponArm.add(cleaver);
    root.add(this.weaponArm);

    return root;
  }

  _makeTrackedMaterial(color) {
    const material = new THREE.MeshLambertMaterial({ color, flatShading: true });
    material.userData.baseColor = material.color.clone();
    
    this.engine.applyPS1Effect(material); // ДОБАВЛЕНО: Эффект PS1 для стражника
    
    this._visualMaterials.push(material);
    return material;
  }
}

export class DialogueNPC {
  constructor(engine, { name = 'Чеширский Скелет', position = new THREE.Vector3(), onMessage = null } = {}) {
    this.engine = engine;
    this.name = name;
    this.position = position.clone();
    this.onMessage = onMessage;
    this.isDialogueNPC = true;
    this.interactionRadius = 4.35;
    this.time = 0;
    this.yaw = 0;

    this.root = this._createSkeletonVisual();
    this.root.name = name;
    this.root.position.copy(this.position);
    this.engine.scene.add(this.root);

    this.dialogue = {
      start: {
        text: 'Зубы скалятся из ниоткуда. «А, путник. Добро пожаловать в Пустоши Зазеркалья — всё, что осталось от партии, которую Королева проиграла самой себе.»',
        choices: [
          { text: 'Что случилось с этим миром?', next: 'islands' },
          { text: 'Как перебраться через пропасти?', next: 'bridges' },
          { text: 'Что за красный пепел падает с неба?', next: 'ash' },
          { text: 'Я промолчу.', close: true },
        ],
      },
      islands: {
        text: '«Мир раскололся, как зеркало об колено. Осталось только то, во что кто-то ещё верит: острова памяти над бездной. Не подходи к краю — бездна помнит всех, кто в неё заглядывал. Поимённо.»',
        choices: [
          { text: 'А что между островами?', next: 'bridges' },
          { text: 'Кто расколол мир?', next: 'rabbit' },
          { text: 'Мрачно. Я пойду.', close: true },
        ],
      },
      bridges: {
        text: '«Между островами висят карты — чья-то недоигранная колода. По ним можно пройти... если карты сегодня в настроении. Помни: козыри держат вес, шестёрки — норов. Прыгай коротко и не смотри вниз.»',
        choices: [
          { text: 'Совет принят.', effect: 'bridgeHint', close: true },
          { text: 'Кто разложил эти карты?', next: 'rabbit' },
          { text: 'Вернёмся к началу.', next: 'start' },
        ],
      },
      ash: {
        text: '«Красный пепел? Это листва Плачущего Леса. Деревья там растут из того, о чём мир жалеет, и роняют жалость на всех внизу. Не стой под ними долго — начнёшь вспоминать чужое.»',
        choices: [
          { text: 'Что ещё есть в Лесу?', next: 'forest' },
          { text: 'Жутко. Дальше.', next: 'start' },
        ],
      },
      forest: {
        text: '«В Лесу торговцы-Шляпники меняют плоть на рассудок и обратно — у них тикает вместо сердца. И клетки с чужим добром: они открываются только кровью. Всё в Пустошах стоит крови, путник. Вопрос лишь чьей.»',
        choices: [
          { text: 'Запомню.', effect: 'forestHint', close: true },
          { text: 'Вернёмся к началу.', next: 'start' },
        ],
      },
      rabbit: {
        text: 'Улыбка гаснет до тонкой линии. «Белый Кролик. Он приходит за теми, кто расплескал рассудок. Не сражайся — время нельзя ранить. Услышишь тиканье за спиной — БЕГИ. И не по прямой: прямые здесь все ведут к нему.»',
        choices: [
          { text: 'Как спастись от него?', next: 'rabbitEscape' },
          { text: 'Я не боюсь.', close: true },
        ],
      },
      rabbitEscape: {
        text: '«Собери рассудок: грибы Пустошей, сделки Шляпников, что угодно. Пока голова полна — он не слышит тебя. А если догнал... что ж. Проснёшься в другом месте, налегке. Кролик — вежливый грабитель: забирает только всё.»',
        choices: [
          { text: 'Спасибо, кость.', effect: 'rabbitHint', close: true },
          { text: 'Вернёмся к началу.', next: 'start' },
        ],
      },
    };
  }

  update(delta, player) {
    this.time += delta;
    this.root.position.copy(this.position);
    this.root.position.y += Math.sin(this.time * 1.7) * 0.045;

    const dx = player.body.position.x - this.position.x;
    const dz = player.body.position.z - this.position.z;
    const targetYaw = Math.atan2(-dx, -dz);
    this.yaw = approachAngle(this.yaw, targetYaw, delta * 1.3);
    this.root.rotation.y = this.yaw;

    this.head.rotation.z = Math.sin(this.time * 1.7) * 0.12;
    this.jaw.position.y = 1.63 + Math.sin(this.time * 3.3) * 0.035;
    this.leftHand.rotation.z = -0.18 + Math.sin(this.time * 1.5) * 0.25;
    this.rightHand.rotation.z = 0.18 - Math.sin(this.time * 1.5) * 0.25;
    this.grinLight.intensity = 1.55 + Math.sin(this.time * 3.1) * 0.28;
  }

  getDialogueNode(id = 'start') {
    return this.dialogue[id] ?? this.dialogue.start;
  }

  applyDialogueEffect(effect) {
    if (!this.onMessage) return;
    // ЛОР ПУСТОШЕЙ: подсказки-шёпоты после ключевых веток диалога.
    const messages = {
      bridgeHint: 'Чеширский Скелет шепчет: карты держат прыжок. Обычно.',
      forestHint: 'Чеширский Скелет шепчет: [E] у клетки — если не жаль крови.',
      rabbitHint: 'Чеширский Скелет шепчет: следи за Рассудком. Тиканье — значит поздно.',
    };
    if (messages[effect]) this.onMessage(messages[effect], 'arcane');
  }

  _createSkeletonVisual() {
    const root = new THREE.Group();
    const bone = new THREE.MeshLambertMaterial({ color: 0xd8ceac, flatShading: true });
    const oldBone = new THREE.MeshLambertMaterial({ color: 0x8b8978, flatShading: true });
    const grin = new THREE.MeshBasicMaterial({ color: 0xc8ff83 });

    // ДОБАВЛЕНО: Эффект PS1 для костей скелета
    this.engine.applyPS1Effect(bone);
    this.engine.applyPS1Effect(oldBone);
    this.engine.applyPS1Effect(grin);

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.24, 0.25), bone);
    pelvis.position.y = 0.75;
    root.add(pelvis);

    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.76, 5), oldBone);
    spine.position.y = 1.16;
    root.add(spine);

    for (let index = 0; index < 5; index += 1) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.035, 3, 6, Math.PI), bone);
      rib.position.set(0, 1.14 + index * 0.105, 0);
      rib.rotation.z = Math.PI;
      root.add(rib);
    }

    this.head = new THREE.Group();
    this.head.position.y = 1.85;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 5), bone);
    skull.scale.y = 0.92;
    this.head.add(skull);
    const leftSocket = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.08, 0.035), oldBone);
    leftSocket.position.set(-0.105, 0.02, -0.3);
    const rightSocket = leftSocket.clone();
    rightSocket.position.x = 0.105;
    this.head.add(leftSocket, rightSocket);
    root.add(this.head);

    this.jaw = new THREE.Group();
    this.jaw.position.y = 1.63;
    const jawBone = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.22), bone);
    jawBone.position.z = -0.02;
    this.jaw.add(jawBone);
    for (let tooth = 0; tooth < 5; tooth += 1) {
      const toothMesh = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.075, 0.035), grin);
      toothMesh.position.set((tooth - 2) * 0.07, 0.055, -0.13);
      this.jaw.add(toothMesh);
    }
    root.add(this.jaw);

    this.leftHand = this._makeSkeletonArm(-0.37, 1.43, -1, bone);
    this.rightHand = this._makeSkeletonArm(0.37, 1.43, 1, bone);
    root.add(this.leftHand, this.rightHand);

    for (const x of [-0.16, 0.16]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.75, 5), oldBone);
      leg.position.set(x, 0.37, 0);
      root.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.32), bone);
      foot.position.set(x, 0.03, -0.1);
      root.add(foot);
    }

    this.grinLight = new THREE.PointLight(0xb7f675, 1.7, 3.6, 2);
    this.grinLight.position.set(0, 1.65, -0.45);
    root.add(this.grinLight);
    return root;
  }

  _makeSkeletonArm(x, y, direction, material) {
    const arm = new THREE.Group();
    arm.position.set(x, y, 0);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.48, 5), material);
    upper.position.y = -0.22;
    upper.rotation.z = direction * 0.22;
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.42, 5), material);
    lower.position.set(direction * 0.1, -0.58, 0);
    lower.rotation.z = direction * -0.25;
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.1, 5, 4), material);
    palm.position.set(direction * 0.17, -0.79, 0);
    arm.add(upper, lower, palm);
    return arm;
  }
}

/**
 * ГИЛЬДИЯ ШЛЯПНИКОВ — торговцы временем.
 * Интерфейс полностью совместим с DialogueNPC (isDialogueNPC, position,
 * interactionRadius, update, getDialogueNode, applyDialogueEffect), поэтому
 * UI.js и Player.tryInteract работают с ним без единого изменения.
 * Торговые эффекты (trade_*) NPC НЕ исполняет сам: он дёргает callback
 * this.onTrade — всю бухгалтерию Плоти/Рассудка ведёт main.js рядом с player.
 */
export class HatterNPC {
  constructor(engine, { name = 'Шляпник-Хронолог', position = new THREE.Vector3(), onMessage = null } = {}) {
    this.engine = engine;
    this.name = name;
    // position приходит и как THREE.Vector3, и как plain-объект точки спавна
    // из чанка ({x, y, z}) — собираем свой вектор, не полагаясь на clone().
    this.position = new THREE.Vector3(position.x, position.y, position.z);
    this.onMessage = onMessage;
    this.onTrade = null;          // main.js: (effect) => изменение статов игрока
    this.isDialogueNPC = true;
    this.interactionRadius = 4.2;
    this.time = 0;
    this.yaw = 0;
    this.spawnRef = null;         // ссылка на merchantSpawn для освобождения claim

    this.root = this._createHatterVisual();
    this.root.name = name;
    this.root.position.copy(this.position);
    this.engine.scene.add(this.root);
    // П.4: цилиндр на пружине — кренится при разворотах башни-торса и
    // вздрагивает каждый «тик» (он же живые часы). Вторичное движение.
    this._hatSpring = new Spring2(130, 7.5);
    this._prevHatYaw = this.yaw;
    this._tickCountdown = 0.6 + Math.random() * 0.6;

    this.dialogue = {
      start: {
        text: 'Из скрученных шестерёнок сочится тиканье. «Время — единственная честная валюта. Плоть и рассудок — мелочь на сдачу. Меняемся?»',
        choices: [
          { text: 'Показывай товар.', next: 'trade' },
          { text: 'Кто ты?', next: 'who' },
          { text: 'Мне ничего не нужно.', close: true },
        ],
      },
      who: {
        text: '«Я опоздал на чаепитие на тридцать лет, и Гильдия вычла их из моего тела. Теперь я — часы, которые торгуют тем, чего у самих не осталось.»',
        choices: [
          { text: 'Показывай товар.', next: 'trade' },
          { text: 'Соболезную. Прощай.', close: true },
        ],
      },
      trade: {
        text: '«Прейскурант честный: платишь тем, что помнишь, получаешь то, что забудешь.» Шестерёнки замирают в ожидании.',
        choices: [
          { text: 'Отдать 20 Плоти за 50 Рассудка.', effect: 'trade_sanity', close: true },
          { text: 'Отдать 30 Рассудка за Фламинго-молот.', effect: 'trade_flamingo', close: true },
          { text: 'Отдать 50 Плоти за Смирительную рубашку.', effect: 'trade_jacket', close: true },
          { text: 'Слишком дорого.', close: true },
        ],
      },
    };
  }

  update(delta, player) {
    this.time += delta;
    this.root.position.copy(this.position);
    this.root.position.y += Math.sin(this.time * 1.1) * 0.03;

    // Медленно поворачивается к игроку всем корпусом, как башенные часы.
    const dx = player.body.position.x - this.position.x;
    const dz = player.body.position.z - this.position.z;
    this.yaw = approachAngle(this.yaw, Math.atan2(-dx, -dz), delta * 0.9);
    this.root.rotation.y = this.yaw;

    // Шестерёнки-позвонки вращаются в противофазе — тело «идёт», стоя на месте.
    for (let i = 0; i < this.gears.length; i += 1) {
      this.gears[i].rotation.y += delta * (i % 2 === 0 ? 0.9 : -1.2);
    }
    this.hat.rotation.y -= delta * 0.15;
    this.tickLight.intensity = 1.4 + Math.sin(this.time * 6.28) * 0.5; // секундная стрелка

    // П.4: шейка шляпы — пружина: разворот торса даёт импульс, шляпа догоняет
    // с овершутом; раз в «тик» корпус вздрагивает, шляпа отвечает дрожью.
    const yawRate = (this.yaw - this._prevHatYaw) / Math.max(delta, 1e-4);
    this._prevHatYaw = this.yaw;
    if (Math.abs(yawRate) > 0.05) {
      this._hatSpring.impulse(clamp(yawRate * 0.045, -0.12, 0.12), 0);
    }
    this._tickCountdown -= delta;
    if (this._tickCountdown <= 0) {
      this._tickCountdown = 1.0 + Math.random() * 0.7;
      this._hatSpring.impulse((Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.1);
    }
    const hs = this._hatSpring.update(delta);
    this.hat.rotation.x = hs.x;
    this.hat.rotation.z = hs.z;
  }

  /**
   * RPG: диалог собирается через buildDialogue() — базовая реализация
   * возвращает статичный this.dialogue, а NightHatterNPC переопределяет её
   * и строит ветки динамически (репутация, выкуп долга, when-фильтры UI).
   */
  buildDialogue() {
    return this.dialogue;
  }

  getDialogueNode(id = 'start') {
    const dialogue = this.buildDialogue();
    return dialogue[id] ?? dialogue.start;
  }

  applyDialogueEffect(effect) {
    // Все торговые эффекты уходят в main.js: NPC не знает, сколько у игрока
    // Плоти, и не должен знать. Прочие эффекты — просто реплики.
    if (effect.startsWith('trade_')) {
      this.onTrade?.(effect);
      return;
    }
    if (this.onMessage) this.onMessage('Шляпник тикает что-то неразборчивое.', 'arcane');
  }

  dispose() {
    this.engine.scene.remove(this.root);
    this.root.traverse((object) => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
  }

  _createHatterVisual() {
    const root = new THREE.Group();
    const rust = new THREE.MeshLambertMaterial({ color: 0x6e4a38, flatShading: true });
    const brass = new THREE.MeshLambertMaterial({ color: 0x97793f, flatShading: true });
    const felt = new THREE.MeshLambertMaterial({ color: 0x3c2b52, flatShading: true });
    const bone = new THREE.MeshLambertMaterial({ color: 0xcabfa4, flatShading: true });
    this.engine.applyPS1Effect(rust);
    this.engine.applyPS1Effect(brass);
    this.engine.applyPS1Effect(felt);
    this.engine.applyPS1Effect(bone);

    // Ноги: неестественно длинные тонкие штыри — «высокий и худой».
    for (const x of [-0.14, 0.14]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.25, 5), rust);
      leg.position.set(x, 0.62, 0);
      root.add(leg);
    }

    // Тело: стопка шестерёнок. Каждая — цилиндр с зубьями-боксами по ободу.
    this.gears = [];
    const gearSpecs = [
      { radius: 0.34, y: 1.42, teeth: 7 },
      { radius: 0.27, y: 1.74, teeth: 6 },
      { radius: 0.31, y: 2.04, teeth: 7 },
    ];
    for (const spec of gearSpecs) {
      const gear = new THREE.Group();
      gear.position.y = spec.y;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(spec.radius, spec.radius, 0.16, 8), rust);
      gear.add(disc);
      for (let t = 0; t < spec.teeth; t += 1) {
        const angle = (t / spec.teeth) * Math.PI * 2;
        const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.09), brass);
        tooth.position.set(Math.cos(angle) * (spec.radius + 0.05), 0, Math.sin(angle) * (spec.radius + 0.05));
        tooth.rotation.y = -angle;
        gear.add(tooth);
      }
      root.add(gear);
      this.gears.push(gear);
    }

    // Худая шея и маленькая голова, задавленная гигантской шляпой.
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.34, 5), bone);
    neck.position.y = 2.32;
    root.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 5), bone);
    head.position.y = 2.56;
    root.add(head);

    // ШЛЯПА: неприлично высокий цилиндр — силуэт, читаемый сквозь туман.
    this.hat = new THREE.Group();
    this.hat.position.y = 2.72;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.06, 8), felt);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.27, 1.05, 7), felt);
    crown.position.y = 0.55;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.12, 7), brass);
    band.position.y = 0.14;
    this.hat.add(brim, crown, band);
    root.add(this.hat);

    // Часовое сердце: тёплый тикающий свет между шестерёнками.
    this.tickLight = new THREE.PointLight(0xe8b25f, 1.6, 4.5, 2);
    this.tickLight.position.y = 1.74;
    root.add(this.tickLight);

    return root;
  }
}

/**
 * НЕМЕЗИДА: БЕЛЫЙ КРОЛИК. Является, когда Рассудок падает ниже 30.
 * Неубиваем, неостановим, не наносит урона — он крадёт ВРЕМЯ (экипировку и
 * место в мире) через rewind. Тело KINEMATIC без collisionResponse: Кролик —
 * не физический объект, а галлюцинация с координатами. Он парит над рельефом
 * (и над безднами — от него не спрятаться на карте-мосте), «касание»
 * проверяется дистанцией, а не контактами солвера.
 */
export class NemesisNPC {
  constructor(engine, { position = new THREE.Vector3(), onMessage = null } = {}) {
    this.engine = engine;
    this.name = 'Белый Кролик';
    this.onMessage = onMessage;
    this.onRewind = null; // main.js: (player) => rewindTime
    this.isAlive = true;
    this.isEnemy = true;
    this.isNemesis = true;
    // Финитные фиктивные значения вместо Infinity: UI-панель цели делит
    // health/maxHealth, а Infinity/Infinity = NaN и ломает ширину полосы.
    // Урон всё равно игнорируется в takeDamage().
    this.maxHealth = 9999;
    this.health = 9999;
    this.scaleFactor = 2.2;
    this.shrinkRemaining = 0;
    this.moveSpeed = 4.6;    // быстрее шага игрока (4.55): пешком не уйти, только бегом
    this.sprintSpeed = 7.4;  // рывок, когда отстал: Кролик всегда где-то за плечом
    this.yaw = 0;
    this.time = 0;
    this.touchGrace = 2.2;   // секунды форы после спавна
    this.hasRewound = false;
    this._immuneToastCooldown = 0;
    this._hitPosition = new THREE.Vector3();

    this.body = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.KINEMATIC,
      collisionResponse: false, // галлюцинацию нельзя толкнуть — и она не толкает
      position: new CANNON.Vec3(position.x, position.y, position.z),
      collisionFilterGroup: CollisionGroups.ENEMY,
      collisionFilterMask: 0,
    });
    this.body.addShape(new CANNON.Sphere(0.9));
    this.engine.physicsWorld.addBody(this.body);

    this.root = this._createRabbitVisual();
    this.root.name = this.name;
    this.engine.scene.add(this.root);
    this._syncVisualFromBody();
  }

  get position() {
    return this.body.position;
  }

  get hitPosition() {
    return this._hitPosition.set(
      this.body.position.x,
      this.body.position.y + 0.9,
      this.body.position.z,
    );
  }

  /** Кролика нельзя ранить: время не истекает от ударов клинка. */
  takeDamage() {
    this._immuneToastCooldown -= 1;
    if (this.onMessage && this._immuneToastCooldown <= 0) {
      this._immuneToastCooldown = 4; // не спамим на каждый взмах
      this.onMessage('Клинок проходит сквозь Кролика, как сквозь минуту.', 'hurt');
    }
    return { applied: 0, died: false };
  }

  /** И уменьшить его нельзя: сгусток мысли тонет в белом мехе. */
  applyShrink() {
    if (this.onMessage) this.onMessage('Кролик не заметил маленькой мысли.', 'hurt');
    return false;
  }

  prePhysics(delta, player) {
    if (this.hasRewound || player.isDead) {
      this.body.velocity.set(0, 0, 0);
      return;
    }
    this.touchGrace = Math.max(0, this.touchGrace - delta);

    const dx = player.body.position.x - this.body.position.x;
    const dz = player.body.position.z - this.body.position.z;
    const distance = Math.hypot(dx, dz);
    this.yaw = approachAngle(this.yaw, Math.atan2(-dx, -dz), delta * 6);

    // Отстал — рвётся спринтом; рядом — идёт «прогулочным» шагом палача.
    const speed = distance > 22 ? this.sprintSpeed : this.moveSpeed;
    this.body.velocity.x = (dx / Math.max(distance, 0.001)) * speed;
    this.body.velocity.z = (dz / Math.max(distance, 0.001)) * speed;

    // Парение: держит ~1.4 м над рельефом, а над бездной просто скользит,
    // не проваливаясь — terrainQuery возвращает -50, но ниже 0.9 не опускаемся.
    const ground = this.engine.terrainQuery
      ? this.engine.terrainQuery(this.body.position.x, this.body.position.z)
      : 0;
    const targetY = Math.max(ground + 1.4, 0.9);
    this.body.velocity.y = (targetY - this.body.position.y) * 3.2;

    // КАСАНИЕ = Time Rewind. Никакого урона по Плоти: Кролик забирает вещи и место.
    if (this.touchGrace <= 0 && distance < 1.9 && Math.abs(player.body.position.y - this.body.position.y) < 2.8) {
      this.rewindTime(player);
    }
  }

  /**
   * Атака Кролика. Сам перенос вещей/тела исполняет main.js (onRewind):
   * NPC не имеет права знать про инвентарь и ChunkManager. Флаг hasRewound
   * гарантирует ровно одно срабатывание — дальше Кролик ждёт деспавна.
   */
  rewindTime(player) {
    if (this.hasRewound) return;
    this.hasRewound = true;
    this.body.velocity.set(0, 0, 0);
    this.onRewind?.(player);
  }

  postPhysics(delta) {
    this.time += delta;
    this._syncVisualFromBody();
    // Сломанные уши дёргаются не в такт — фирменный тик галлюцинации.
    this.leftEar.rotation.z = 0.34 + Math.sin(this.time * 9.7) * 0.07;
    this.rightEar.rotation.z = -0.52 + Math.sin(this.time * 7.3 + 2) * 0.09;
    // Часы качаются и пульсируют: единственный тёплый свет в кадре — у палача.
    this.watchArm.rotation.x = -0.7 + Math.sin(this.time * 1.9) * 0.18;
    this.watchLight.intensity = 3.2 + Math.sin(this.time * 12.56) * 0.9;
    this.watch.rotation.y += delta * 2.4;
  }

  dispose() {
    this.isAlive = false;
    this.engine.physicsWorld.removeBody(this.body);
    this.engine.scene.remove(this.root);
    this.root.traverse((object) => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
  }

  _syncVisualFromBody() {
    this.root.position.set(
      this.body.position.x,
      this.body.position.y - 1.0,
      this.body.position.z,
    );
    this.root.rotation.y = this.yaw;
  }

  _createRabbitVisual() {
    const root = new THREE.Group();
    const fur = new THREE.MeshLambertMaterial({ color: 0xd9d2c8, flatShading: true });
    const oldFur = new THREE.MeshLambertMaterial({ color: 0xa8a098, flatShading: true });
    const gold = new THREE.MeshBasicMaterial({ color: 0xffd27a });
    const redEye = new THREE.MeshBasicMaterial({ color: 0xff2b3a });
    this.engine.applyPS1Effect(fur);
    this.engine.applyPS1Effect(oldFur);

    // Гротескно вытянутый торс: гуманоид, которого «растянуло» временем.
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 1.5, 6), fur);
    torso.position.y = 1.15;
    root.add(torso);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.42), oldFur);
    chest.position.y = 1.75;
    root.add(chest);

    // Узкая голова с плоской мордой.
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 6, 5), fur);
    head.position.y = 2.25;
    head.scale.set(0.85, 1.2, 0.95);
    root.add(head);
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.18), oldFur);
    muzzle.position.set(0, 2.18, -0.3);
    root.add(muzzle);
    for (const x of [-0.11, 0.11]) {
      const eyeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.03), redEye);
      eyeMesh.position.set(x, 2.31, -0.29);
      root.add(eyeMesh);
    }

    // ДЛИННЫЕ ЛОМАНЫЕ УШИ: два сегмента с изломом в разные стороны.
    this.leftEar = this._makeBrokenEar(-0.15, 0.34, fur, oldFur);
    this.rightEar = this._makeBrokenEar(0.15, -0.52, fur, oldFur);
    root.add(this.leftEar, this.rightEar);

    // Свободная лапа — неестественно длинная, до земли.
    const idleArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.35, 0.18), fur);
    idleArm.position.set(-0.52, 1.35, 0);
    idleArm.rotation.z = 0.12;
    root.add(idleArm);

    // ЛАПА С ЧАСАМИ: держит светящийся диск перед собой, как приговор.
    this.watchArm = new THREE.Group();
    this.watchArm.position.set(0.52, 1.95, 0);
    this.watchArm.rotation.x = -0.7;
    const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.18), fur);
    armMesh.position.y = -0.5;
    this.watchArm.add(armMesh);

    this.watch = new THREE.Group();
    this.watch.position.set(0, -1.05, -0.12);
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.07, 10), gold);
    dial.rotation.x = Math.PI / 2;
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.02), redEye);
    hand.position.set(0, 0.05, -0.05);
    this.watch.add(dial, hand);
    this.watchArm.add(this.watch);

    this.watchLight = new THREE.PointLight(0xffd27a, 3.2, 8, 2);
    this.watchLight.position.set(0, -1.05, -0.3);
    this.watchArm.add(this.watchLight);
    root.add(this.watchArm);

    // Ноги-ходули.
    for (const x of [-0.2, 0.2]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 1.0, 5), oldFur);
      leg.position.set(x, 0.5, 0);
      root.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.52), fur);
      foot.position.set(x, 0.05, -0.12);
      root.add(foot);
    }

    // Гротеск достигается масштабом: та же кукла, но 2.2x — выше любого дома-гриба.
    root.scale.setScalar(this.scaleFactor);
    return root;
  }

  _makeBrokenEar(x, kink, fur, oldFur) {
    const ear = new THREE.Group();
    ear.position.set(x, 2.5, 0);
    ear.rotation.z = kink;
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.05), fur);
    lower.position.y = 0.3;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.55, 0.045), oldFur);
    upper.position.set(0, 0.78, 0);
    upper.rotation.z = -kink * 2.1; // излом в противоположную сторону
    ear.add(lower, upper);
    return ear;
  }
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
