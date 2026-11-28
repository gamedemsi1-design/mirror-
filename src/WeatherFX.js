// FILE: src/WeatherFX.js
// П.2 «КАРТИНКА»: ПОГОДА ГЛАЗАМИ. World.js ведёт климатическую машину
// (gs.weather: clear/rain/fog/storm по таблицам биома) и дышит светом/туманом;
// этот модуль добавляет то, что игрок ЧИТАЕТ кожей:
//   - дождь и пеплопад как GPU-осадки (src/Particles.js, режим wrap);
//   - туманные банки — большие мягкие спрайты, ползущие над землёй;
//   - «стеклянный ливень» — метеорный ивент Кристальной Пустоши во время
//     грозы: болид с неба, звон, искры; упавшее рядом стекло оборачивается
//     кристаллом (геймплей просит main через onGlassImpact);
//   - кинематографичная реакция постцепочки: экспозиция и bloom легонько
//     проседают в непогоду (камера «щурится»), болид в грозу светится ярче.
//
// Плюс эмбиент биома: Грибные Пустоши светятся спорами, Кристальная — пылью,
// Пепельная дышит тлеющей золой, Болото кишит мошкой у тёплых точек.

import * as THREE from 'three';
import { packKey } from './ChunkManager.js';

const _v1 = new THREE.Vector3();

// Упорядоченный байер-порог 8x8 (0..63): край туманной банки распадается
// ретро-шахматкой вместо современного градиентного мыла — в духе дизер-
// палитры постцепочки. Числа — классическая матрица Байера.
const _BAYER8 = [
   0, 32,  8, 40,  2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44,  4, 36, 14, 46,  6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
   3, 35, 11, 43,  1, 33,  9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47,  7, 39, 13, 45,  5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];

/**
 * Туманная банка. БАГ-ФИКС №21: прежний PSX-спрайт (64px, NearestFilter,
 * агрессивный байер-порог) на экране читался как «плоская пнг-клякса» —
 * жёсткая зернистая кромка ловила глаз. Теперь 128px, спад мягче ((1-d)^2.2),
 * дизер оставлен только как лёгкая ретро-фактура внутри тела (порог давит
 * лишь хвост альфы), а LinearFilter стягивает кромку в дым — плоскости
 * больше не «пнгшат», они туманятся.
 */
function makeFogSpriteTexture() {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - c) / c;
      const dy = (y - c) / c;
      const d = Math.sqrt(dx * dx + dy * dy);
      const target = Math.max(0, 1 - d);
      const alpha = target <= 0 ? 0 : target ** 2.2 * 0.8;
      const t = (_BAYER8[(y & 7) * 8 + (x & 7)] + 0.5) / 64;
      const i = (y * size + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      // Дизер работает только на тонкой альфе (хвост), тело — честный градиент.
      img.data[i + 3] = alpha > 0.22 ? Math.round(alpha * 255) : (alpha >= t * 0.22 ? Math.round(alpha * 255) : 0);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.name = 'WeatherFX.FogBank';
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

function makeMeteorTexture() {
  const w = 64; const h = 256;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.72, 'rgba(210,235,255,0.55)');
  g.addColorStop(0.94, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Поперечно — тоже спадаем, чтобы хвост был «иглой», а не полосой.
  const img = ctx.getImageData(0, 0, w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = Math.abs(x - w / 2) / (w / 2);
      const i = (y * w + x) * 4;
      img.data[i + 3] *= Math.max(0, 1 - dx * dx);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.name = 'WeatherFX.MeteorTail';
  return tex;
}

/** Мягкое затухание: val сходится к target со скоростью rate 1/сек-подобной. */
function chase(current, target, rate, delta) {
  return current + (target - current) * Math.min(1, rate * delta);
}

export class WeatherFX {
  /**
   * @param {Engine} engine
   * @param {GameState} gs — читаем gs.weather
   * @param {ParticleFX} particles
   * @param {AudioManager} audio
   * @param {World} world — для высоты земли под туман/болиды
   */
  constructor(engine, gs, particles, audio, world) {
    this.engine = engine;
    this.gs = gs;
    this.particles = particles;
    this.audio = audio;
    this.world = world;

    /** main.js: (x, z) => {} — зовётся, когда болид лёг рядом с игроком. */
    this.onGlassImpact = null;

    // Визуальные интенсивности (плавно догоняют цели).
    this._vis = { rain: 0, ash: 0, fog: 0, spore: 0, mote: 0, wind: 0.7, windDir: Math.random() * Math.PI * 2 };
    this._windVec = new THREE.Vector3(0.4, 0, 0.2);

    // Экспозиция/bloom — кэш базовых, к целям идём демпфированно.
    this._baseExposure = engine.renderer.toneMappingExposure || 1.05;
    this._baseBloom = engine.bloomPass ? engine.bloomPass.strength : 0.95;
    this._grade = { exposure: 1, bloom: 1 };

    // --- ТУМАННЫЕ БАНКИ ---
    this._fogTex = makeFogSpriteTexture();
    this._banks = [];
    for (let i = 0; i < 12; i += 1) {
      const mat = new THREE.SpriteMaterial({
        map: this._fogTex,
        color: 0xbfd2ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false, // банка сама — кусок тумана, двойное гашение даст дыру
      });
      const spr = new THREE.Sprite(mat);
      spr.scale.setScalar(34 + Math.random() * 30);
      spr.renderOrder = 10;
      spr.visible = false;
      this.engine.scene.add(spr);
      this._banks.push({ spr, x: 0, y: 0, z: 0, vx: 0, vz: 0, age: 999, seed: Math.random() });
    }

    // --- СТЕКЛЯННЫЙ ЛИВЕНЬ: пул болидов ---
    this._meteorTex = makeMeteorTexture();
    this._meteors = [];
    for (let i = 0; i < 4; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        map: this._meteorTex,
        color: 0xd8ecff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      const geo = new THREE.PlaneGeometry(0.9, 15);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 13;
      this.engine.scene.add(mesh);
      this._meteors.push({
        mesh, active: false, t: 0,
        from: new THREE.Vector3(), to: new THREE.Vector3(),
      });
    }
    this._meteorTimer = 18 + Math.random() * 22; // до первого ливня
    this._impactFeel = 0; // лёгкая «дрожь неба» при близком ударе (читается main)

    // ПЛАВНАЯ СМЕНА «СУЩЕСТВ» (пожелание 4): биом переключаем с задержкой
    // (дебаунс 1.4 с), а интенсивности/тинты догоняют медленно — границы
    // провинций перестают «хлопать» в лицо новым роем частиц.
    this._biomeShown = null;
    this._biomeHold = 0;
    this._tintTargets = {
      ash: new THREE.Vector3(), ashCur: new THREE.Vector3(),
      rain: new THREE.Vector3(), rainCur: new THREE.Vector3(),
      spore: new THREE.Vector3(), sporeCur: new THREE.Vector3(),
    };

    this._anchorTimer = 0;
    this._emberAnchors = []; // переиспользуемые массивы точек {x,y,z}
    this._midgeAnchors = [];
    for (let i = 0; i < 40; i += 1) this._emberAnchors.push({ x: 0, y: -1200, z: 0 });
    for (let i = 0; i < 30; i += 1) this._midgeAnchors.push({ x: 0, y: -1200, z: 0 });
  }

  /** Позиция «фокуса»: игрок в игре, камера в меню. */
  update(delta, focus, biomeId) {
    const v = this._vis;
    const weather = this.gs.weather ?? 'clear';
    // БАГ-ФИКС №21: банкам нужен фокус и внутри (гащение у камеры).
    if (!this._lastFocus) this._lastFocus = { x: focus.x, y: focus.y, z: focus.z };
    this._lastFocus.x = focus.x; this._lastFocus.y = focus.y; this._lastFocus.z = focus.z;

    // --- ЦЕЛИ ПО КЛИМАТУ ---
    let rainT = 0; let ashT = 0; let fogT = 0;
    // БАГ-ФИКС №21: туманные банки — только в НЕПОГОДУ. В ясный день цель 0
    // (было 0.12 — банка-другая «вылезала» постоянно и воспринималась багом),
    // в дождь/грозу — редкая дымка у земли, в туман — полный кисель.
    switch (weather) {
      case 'rain': rainT = 0.85; fogT = 0.14; break;
      case 'fog': fogT = 1.0; break;
      case 'storm': rainT = 1.0; fogT = 0.26; break;
      default: fogT = 0.0; break;
    }
    // Пепельная Пустошь (биом 5): шторм идёт пеплом, а не водой.
    // БАГ-ФИКС №35: ясный пеплопад больше не фонит постоянно — он эмбиентный,
    // его цель считается ниже и вдвое слабее (0.16), с общей огибающей роя.
    let ashAmbientT = 0;
    if (biomeId === 5) {
      ashT = rainT;
      rainT = 0;
      v.windTarget = weather === 'storm' ? 9 : 2.2;
    } else {
      v.windTarget = weather === 'storm' ? 8 : (weather === 'rain' ? 3.2 : 0.9);
    }
    // --- ДЕБАУНС БИОМА: новая провинция признаётся своей после 1.4 с ---
    if (this._biomeShown === null) this._biomeShown = biomeId;
    if (biomeId !== this._biomeShown) {
      this._biomeHold += delta;
      if (this._biomeHold >= 1.4) {
        this._biomeShown = biomeId;
        this._biomeHold = 0;
      }
    } else {
      this._biomeHold = 0;
    }
    const shown = this._biomeShown;

    // Эмбиент биомов: живое наполнение даже в ясный день (по ПОКАЗАННОМУ биому).
    // БАГ-ФИКС №35: РОЙ ДЫШИТ. Пять жалоб из десяти были про «частицы ВСЕГДА
    // и их СЛИШКОМ много»: споры/пыль/ясный пепел висели на экране беспрерывно
    // (цели 0.4–0.5 без единого окна штиля) и читались как визуальный шум.
    // Цели урезаны вдвое, а сверху — медленная огибающая из двух несоизмеримых
    // волн (~87 с и ~49 с): рой волной набирает силу и надолго стихает до
    // полного штиля — мир «выдыхает», всегдашнего фона больше нет.
    let sporeT = 0; let moteT = 0;
    if (shown === 0) sporeT = 0.24;
    else if (shown === 4) sporeT = 0.2;
    else if (shown === 3) moteT = 0.24;
    else if (shown === 2) ashAmbientT = Math.max(ashAmbientT, 0.1); // Кладбище Часов — золотая пыль веков
    if (biomeId === 5 && weather === 'clear') ashAmbientT = Math.max(ashAmbientT, 0.16);
    const tEnv = this._accTime(1);
    const wEnv = Math.sin(tEnv * (Math.PI * 2 / 87)) * 0.55 + Math.sin(tEnv * (Math.PI * 2 / 49) + 1.9) * 0.45;
    let ambientEnv = (wEnv + 0.25) / 1.25;
    ambientEnv = ambientEnv < 0 ? 0 : ambientEnv > 1 ? 1 : ambientEnv;
    ambientEnv = ambientEnv * ambientEnv * (3 - 2 * ambientEnv); // smoothstep: у штиля длинные плато нуля
    sporeT *= ambientEnv;
    moteT *= ambientEnv;
    if (ashAmbientT > 0) ashT = Math.max(ashT, ashAmbientT * (0.25 + 0.75 * ambientEnv));

    fogT = Math.min(1, fogT);
    v.rain = chase(v.rain, rainT, 0.55, delta);
    v.ash = chase(v.ash, ashT, 0.55, delta);
    v.fog = chase(v.fog, fogT, 0.4, delta);
    // Эмбиентные «существа» догоняют в 3 раза ленивее — переход ~7 с,
    // на глаз не читается как смена, читается как «поплыло».
    v.spore = chase(v.spore, sporeT, 0.18, delta);
    v.mote = chase(v.mote, moteT, 0.18, delta);
    v.wind = chase(v.wind, v.windTarget, 0.5, delta);
    v.windDir += delta * 0.03 * Math.sin(this._accTime(0.4));

    this.particles.setIntensity('rain', v.rain);
    this.particles.setIntensity('ash', v.ash);
    this.particles.setIntensity('spore', v.spore);
    this.particles.setIntensity('mote', v.mote);
    this._windVec.set(Math.cos(v.windDir), 0, Math.sin(v.windDir)).multiplyScalar(v.wind);
    this.particles.setWind(this._windVec.x, this._windVec.z);

    // Биомные перекраски — ПЛАВНО: цель меняется по дебаунсу, сам цвет
    // ползёт к ней ~3 с (Particles.js линеаризует hex в Vector3).
    const T = this._tintTargets;
    T.ash.set(..._hexRGB(shown === 2 ? 0xbaa26b : 0x8f8f99));
    T.rain.set(..._hexRGB(shown === 4 ? 0x8fbf9a : 0x9fb4d8));
    T.spore.set(..._hexRGB(shown === 4 ? 0xb9f0a0 : 0xa7f0c0));
    this._lerpTint('ash', T.ash, delta);
    this._lerpTint('rain', T.rain, delta);
    this._lerpTint('spore', T.spore, delta);

    // --- КИНЕМА-ГРЕЙД (п.1 в связке с п.2): камера «щурится» в непогоду ---
    const g = this._grade;
    g.exposure = chase(g.exposure, weather === 'storm' ? 0.84 : weather === 'rain' ? 0.93 : weather === 'fog' ? 0.9 : 1, 0.6, delta);
    g.bloom = chase(g.bloom, weather === 'storm' ? 1.14 : weather === 'rain' ? 1.02 : 1, 0.7, delta);
    // NG+ сам тонирует свет законом круга — здесь только экспозиционный грейд.
    this.engine.renderer.toneMappingExposure = this._baseExposure * g.exposure;
    if (this.engine.bloomPass) this.engine.bloomPass.strength = this._baseBloom * g.bloom;

    // --- ТУМАННЫЕ БАНКИ: дрейф, умирание, респавн у края ---
    this._updateBanks(delta, focus);

    // --- СТЕКЛЯННЫЙ ЛИВЕНЬ (метеорный ивент Кристальной Пустоши) ---
    this._updateMeteors(delta, focus, biomeId, weather);

    // --- ЯКОРЯ УГЛЕЙ/МОШКИ: пересобираем из мира раз в пару секунд ---
    this._anchorTimer -= delta;
    if (this._anchorTimer <= 0) {
      this._anchorTimer = 2.6;
      this._refreshAnchors(focus);
    }
  }

  _accTime(x) { return performance.now() * 0.001 * (x || 1); }

  /** Цвет вида ползёт к цели со скоростью ~0.3/с — глаз не ловит перескока. */
  _lerpTint(kind, target, delta) {
    const u = this.particles.kinds[kind]?.mat.uniforms.uColor?.value;
    if (!u) return;
    const k = Math.min(1, 0.3 * delta);
    u.x += (target.x - u.x) * k;
    u.y += (target.y - u.y) * k;
    u.z += (target.z - u.z) * k;
  }

  _updateBanks(delta, focus) {
    const v = this._vis;
    const windX = this._windVec.x * 0.5;
    const windZ = this._windVec.z * 0.5;
    for (let i = 0; i < this._banks.length; i += 1) {
      const b = this._banks[i];
      if (b.spr.visible) {
        b.age += delta;
        b.x += (b.vx + windX) * delta;
        b.z += (b.vz + windZ) * delta;
        b.y += Math.sin(b.age * 0.35 + b.seed * 9) * delta * 0.35;
        b.spr.position.set(b.x, b.y, b.z);
        const dx = b.x - focus.x; const dz = b.z - focus.z;
        if (b.age > 55 || dx * dx + dz * dz > 80 * 80) {
          b.spr.visible = false;
          b.age = 999;
        }
        // Наплыв/спад по жизни банки + БАГ-ФИКС №21: гашение вблизи камеры,
        // чтобы спрайт не бил в лицо «плоской стеной» (диск сцены — 14..30 м).
        const born = Math.min(1, b.age / 7);
        const dxC = b.x - this._lastFocus.x; const dzC = b.z - this._lastFocus.z;
        const nearFade = Math.min(1, Math.max(0, (Math.hypot(dxC, dzC) - 14) / 16));
        const opacity = v.fog * 0.16 * born * nearFade;
        b.spr.material.opacity = opacity;
      }
      // Медленный респавн: держим столько банок, сколько тумана в воздухе.
      const want = Math.round(v.fog * this._banks.length);
      if (!b.spr.visible && i < want) {
        const ang = Math.random() * Math.PI * 2;
        // БАГ-ФИКС №21: банки рождаются дальше (38–72 м) — не выныривают из-за плеча.
        const dist = 38 + Math.random() * 34;
        b.x = focus.x + Math.cos(ang) * dist;
        b.z = focus.z + Math.sin(ang) * dist;
        const ground = this.world?.chunkManager?.getHeightAt?.(b.x, b.z) ?? focus.y;
        b.y = Math.max(ground, focus.y - 6) + 7 + Math.random() * 7;
        b.vx = (Math.random() - 0.5) * 0.7;
        b.vz = (Math.random() - 0.5) * 0.7;
        b.age = 0;
        // Цвет банки = чуть осветлённый цвет текущего тумана сцены.
        if (this.engine.scene.fog) {
          b.spr.material.color.copy(this.engine.scene.fog.color).lerp(_WHITE, 0.35);
        }
        b.spr.scale.setScalar(30 + Math.random() * 34);
        b.spr.visible = true;
      }
    }
  }

  _updateMeteors(delta, focus, biomeId, weather) {
    // Новые болиды: только Кристальная Пустошь в грозу.
    this._meteorTimer -= delta;
    if (this._meteorTimer <= 0) {
      this._meteorTimer = 7 + Math.random() * 13;
      if (biomeId === 3 && weather === 'storm') this._launchMeteor(focus);
    }
    for (const m of this._meteors) {
      if (!m.active) continue;
      m.t += delta / 0.85;
      if (m.t >= 1) {
        m.active = false;
        m.mesh.visible = false;
        this._meteorImpact(m);
        continue;
      }
      _v1.lerpVectors(m.from, m.to, m.t);
      m.mesh.position.copy(_v1);
      // Игла всегда смотрит в направлении полёта (билборд к камере ненужен —
      // DoubleSide + rotation по dir даёт убедительный болид).
      m.mesh.lookAt(m.to);
      m.mesh.material.opacity = Math.min(1, m.t * 4) * (1 - Math.max(0, (m.t - 0.78) / 0.22)) * 0.95;
    }
  }

  _launchMeteor(focus) {
    const m = this._meteors.find((mm) => !mm.active);
    if (!m) return;
    const ang = Math.random() * Math.PI * 2;
    const dist = 8 + Math.random() * 22;
    const tx = focus.x + Math.cos(ang) * dist;
    const tz = focus.z + Math.sin(ang) * dist;
    const ground = this.world?.chunkManager?.getHeightAt?.(tx, tz) ?? focus.y;
    m.from.set(tx + (Math.random() - 0.5) * 10, ground + 30 + Math.random() * 10, tz + (Math.random() - 0.5) * 10);
    m.to.set(tx, ground + 0.4, tz);
    m.t = 0;
    m.active = true;
    m.mesh.visible = true;
    m.mesh.material.opacity = 0;
    this.audio?.playChime?.(0.42);
  }

  _meteorImpact(m) {
    // Звон + фонтан стеклянных искр; близкое падение — геймплей через хук.
    this.particles.burst('glass', m.to.x, m.to.y + 0.3, m.to.z, 16, { color: 0xcfeaff, speed: 1.25, up: 0.8 });
    this.audio?.playChime?.(0.85);
    if (this.onGlassImpact) this.onGlassImpact(m.to.x, m.to.z);
  }

  /** Якоря для углей (очаговые точки haven) и мошек (лампы/гнили биома). */
  _refreshAnchors(focus) {
    const cm = this.world?.chunkManager;
    if (!cm) return;
    let e = 0; let mi = 0;
    const biomeId = this.world.currentBiomeId ?? 0;
    const wantMidge = biomeId === 0 || biomeId === 1 || biomeId === 4;
    const cx = Math.floor(focus.x / cm.chunkSize);
    const cz = Math.floor(focus.z / cm.chunkSize);
    for (let gx = cx - 1; gx <= cx + 1; gx += 1) {
      for (let gz = cz - 1; gz <= cz + 1; gz += 1) {
        // БАГ-ФИКС №11: ключи карты чанков — ЧИСЛА packKey(cx,cz), а не строки
        // `${cx},${cz}`: прежняя строковая выборка мазала мимо Map всегда, и угли
        // очагов/мошкара у грибов не получали якорей НИ РАЗУ за жизнь проекта.
        const chunk = cm.chunks.get(packKey(gx, gz));
        if (!chunk) continue;
        const pts = chunk.glowPoints;
        for (let i = 0; i < pts.length; i += 1) {
          const g = pts[i];
          // Очаг/'haven' греет угли; съестные грибы (не съеденные) — мошкару.
          if (g.kind === 'haven' && e < this._emberAnchors.length) {
            const a = this._emberAnchors[e];
            a.x = g.x; a.y = g.y - 2.6; a.z = g.z;
            e += 1;
          } else if (wantMidge && g.kind !== 'haven' && mi < this._midgeAnchors.length) {
            if (((i * 7) & 3) === 0) { // редкая выборка, чтобы не кишело всё подряд
              const a = this._midgeAnchors[mi];
              a.x = g.x; a.y = g.y - 2.9; a.z = g.z;
              mi += 1;
            }
          }
        }
      }
    }
    for (; e < this._emberAnchors.length; e += 1) this._emberAnchors[e].y = -1200;
    for (; mi < this._midgeAnchors.length; mi += 1) this._midgeAnchors[mi].y = -1200;
    this.particles.setAnchors('ember', this._emberAnchors);
    this.particles.setAnchors('midge', this._midgeAnchors);
  }

  dispose() {
    for (const b of this._banks) {
      this.engine.scene.remove(b.spr);
      b.spr.material.dispose();
    }
    for (const m of this._meteors) {
      this.engine.scene.remove(m.mesh);
      m.mesh.geometry.dispose();
      m.mesh.material.dispose();
    }
    this._fogTex.dispose();
    this._meteorTex.dispose();
  }
}

const _WHITE = new THREE.Color(0xffffff);
// _WHITE определён наверху файла (рядом с _v1).

/** hex → [r, g, b] (0..1) без аллокаций вектора. */
function _hexRGB(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
