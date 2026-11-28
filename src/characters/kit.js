// FILE: src/characters/kit.js
// Инструментарий процедурных персонажей «Пустошей Зазеркалья».
//
// Стилистика (её держим строго, чтобы модели не выпадали из мира):
//  * только примитивы three.js с НИЗКИМ числом сегментов (4–8): гранёный
//    силуэт PS1, никакой «гладкой» геометрии;
//  * MeshLambertMaterial + flatShading — плоские грани ловят свет фонаря;
//  * PS1 vertex jitter через engine.applyPS1Effect (если движок передан);
//  * светящиеся детали (глаза, камни, циферблаты) — MeshBasicMaterial, их
//    подхватывает bloom движка;
//  * вперёд смотрит −Z (как у старых моделей стражника/героя).
//
// Каждый материал, созданный через kit.mat(), получает userData.baseColor и
// отдаётся в колбэк track() — так hurt-flash врагов/героя работает без правок.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export class Kit {
  /**
   * @param {object} opts
   * @param {object} [opts.engine]  — Engine (нужен только applyPS1Effect)
   * @param {(m: THREE.Material) => void} [opts.track] — регистрация материала
   * @param {number} [opts.seed]    — зерно детерминированного «шума» лохмотьев
   */
  constructor({ engine = null, track = null, seed = 1 } = {}) {
    this.engine = engine;
    this.track = track;
    this._seed = seed >>> 0 || 1;
    this.materials = [];
    this._cache = new Map();
  }

  /** Детерминированный псевдослучай 0..1 — лохмотья одинаковы при каждой сборке. */
  rand() {
    this._seed = (this._seed * 1664525 + 1013904223) >>> 0;
    return this._seed / 4294967296;
  }

  /** Гранёный ламберт-материал мира (кэшируется по цвету внутри одной модели). */
  mat(hex, { side = THREE.FrontSide, key = '' } = {}) {
    const cacheKey = `m${hex}|${side}|${key}`;
    if (this._cache.has(cacheKey)) return this._cache.get(cacheKey);
    const material = new THREE.MeshLambertMaterial({ color: hex, flatShading: true, side });
    material.userData.baseColor = material.color.clone();
    this.engine?.applyPS1Effect?.(material);
    this.track?.(material);
    this.materials.push(material);
    this._cache.set(cacheKey, material);
    return material;
  }

  /** Самосветящаяся деталь (bloom). В hurt-flash не участвует — как и раньше. */
  glow(hex, { transparent = false, opacity = 1, key = '' } = {}) {
    const cacheKey = `g${hex}|${opacity}|${key}`;
    if (this._cache.has(cacheKey)) return this._cache.get(cacheKey);
    const material = new THREE.MeshBasicMaterial({ color: hex, transparent, opacity, depthWrite: !transparent });
    this.materials.push(material);
    this._cache.set(cacheKey, material);
    return material;
  }

  // ---------------------------------------------------------------------------
  // Примитивы. Сигнатура единая: (...размеры, material, pos, rot, parent, scale)
  // pos/rot/scale — массивы [x, y, z] (или число для равномерного scale).
  // ---------------------------------------------------------------------------

  _place(mesh, pos, rot, parent, scale) {
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    if (scale !== undefined && scale !== null) {
      if (typeof scale === 'number') mesh.scale.setScalar(scale);
      else mesh.scale.set(scale[0], scale[1], scale[2]);
    }
    parent?.add(mesh);
    return mesh;
  }

  group(pos, rot, parent, name) {
    const g = new THREE.Group();
    if (name) g.name = name;
    return this._place(g, pos, rot, parent);
  }

  box(w, h, d, material, pos, rot, parent, scale) {
    return this._place(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material), pos, rot, parent, scale);
  }

  cyl(rTop, rBottom, h, seg, material, pos, rot, parent, scale, openEnded = false) {
    return this._place(
      new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, openEnded), material),
      pos, rot, parent, scale,
    );
  }

  cone(r, h, seg, material, pos, rot, parent, scale, openEnded = false) {
    return this._place(new THREE.Mesh(new THREE.ConeGeometry(r, h, seg, 1, openEnded), material), pos, rot, parent, scale);
  }

  sphere(r, ws, hs, material, pos, rot, parent, scale) {
    return this._place(new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), material), pos, rot, parent, scale);
  }

  /** Полусфера / сегмент сферы (шляпки грибов, купола шлемов). */
  dome(r, ws, hs, thetaLen, material, pos, rot, parent, scale) {
    return this._place(
      new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, thetaLen), material),
      pos, rot, parent, scale,
    );
  }

  ico(r, material, pos, rot, parent, scale, detail = 0) {
    return this._place(new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), material), pos, rot, parent, scale);
  }

  oct(r, material, pos, rot, parent, scale) {
    return this._place(new THREE.Mesh(new THREE.OctahedronGeometry(r, 0), material), pos, rot, parent, scale);
  }

  dodeca(r, material, pos, rot, parent, scale) {
    return this._place(new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), material), pos, rot, parent, scale);
  }

  torus(R, r, radialSeg, tubularSeg, arc, material, pos, rot, parent, scale) {
    return this._place(
      new THREE.Mesh(new THREE.TorusGeometry(R, r, radialSeg, tubularSeg, arc), material),
      pos, rot, parent, scale,
    );
  }

  /**
   * Драпировка: открытый сектор цилиндра (плащи, капюшоны, юбки).
   * theta 0 = +Z (спина), поэтому спинной плащ — thetaStart −π/2, длина π.
   */
  drape(rTop, rBottom, h, seg, thetaStart, thetaLen, material, pos, rot, parent, scale) {
    return this._place(
      new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, true, thetaStart, thetaLen), material),
      pos, rot, parent, scale,
    );
  }

  /** Пометить объект как анимируемый: запекание его не сольёт. */
  keep(object) {
    object.userData.keep = true;
    return object;
  }

  light(hex, intensity, distance, pos, parent) {
    const l = new THREE.PointLight(hex, intensity, distance, 2);
    return this._place(l, pos, null, parent);
  }

  // ---------------------------------------------------------------------------
  // Составные детали, общие для всего Зазеркалья
  // ---------------------------------------------------------------------------

  /**
   * Плоское сердечко-эмблема Красного Двора (смотрит в −Z).
   * Две «подушки»-цилиндра + ромб: читается даже 8-пиксельным пятном.
   */
  heart(size, material, pos, rot, parent, depth = 0.03) {
    const g = this.group(pos, rot, parent);
    const r = size * 0.3;
    for (const sx of [-1, 1]) {
      this.cyl(r, r, depth, 6, material, [sx * r * 0.82, r * 0.35, 0], [Math.PI / 2, 0, 0], g);
    }
    this.box(size * 0.52, size * 0.52, depth, material, [0, -r * 0.28, 0], [0, 0, Math.PI / 4], g);
    return g;
  }

  /** Пика (масть) — для Картового Стража и гербов. */
  spade(size, material, pos, rot, parent, depth = 0.03) {
    const g = this.group(pos, rot, parent);
    const r = size * 0.3;
    for (const sx of [-1, 1]) {
      this.cyl(r, r, depth, 6, material, [sx * r * 0.82, -r * 0.2, 0], [Math.PI / 2, 0, 0], g);
    }
    this.box(size * 0.52, size * 0.52, depth, material, [0, r * 0.45, 0], [0, 0, Math.PI / 4], g);
    this.box(size * 0.12, size * 0.4, depth, material, [0, -r * 1.2, 0], null, g);
    return g;
  }

  /** Шестерёнка: диск + зубья. axis 'y' — плашмя, 'z' — смотрит вперёд. */
  gear(radius, thickness, teeth, discMat, toothMat, pos, rot, parent, axis = 'y') {
    const g = this.group(pos, rot, parent);
    const inner = this.group(null, axis === 'z' ? [Math.PI / 2, 0, 0] : null, g);
    this.cyl(radius, radius, thickness, Math.max(6, teeth), discMat, null, null, inner);
    for (let t = 0; t < teeth; t += 1) {
      const a = (t / teeth) * Math.PI * 2;
      this.box(radius * 0.28, thickness * 0.9, radius * 0.28, toothMat,
        [Math.cos(a) * (radius + radius * 0.12), 0, Math.sin(a) * (radius + radius * 0.12)], [0, -a, 0], inner);
    }
    this.cyl(radius * 0.25, radius * 0.25, thickness * 1.3, 5, toothMat, null, null, inner);
    return g;
  }

  /**
   * Рваный подол: кольцо узких лоскутов разной длины вокруг оси Y.
   * Даёт фирменный «гримдарк»-силуэт плащей без единой текстуры.
   */
  tatters(radius, y, count, minLen, maxLen, width, material, parent, { arc = Math.PI * 2, start = 0, tilt = 0.18, thick = 0.03 } = {}) {
    const g = this.group([0, y, 0], null, parent);
    for (let i = 0; i < count; i += 1) {
      const a = start + (arc * (i + 0.5)) / count;
      const len = minLen + (maxLen - minLen) * this.rand();
      const strip = this.box(width * (0.75 + this.rand() * 0.5), len, thick, material,
        [Math.sin(a) * radius, -len / 2, Math.cos(a) * radius], null, g);
      strip.rotation.y = a;
      strip.rotation.x = tilt * (0.6 + this.rand() * 0.8);
      strip.rotation.z = (this.rand() - 0.5) * 0.18;
    }
    return g;
  }

  /** Цепочка из звеньев-торов между двумя точками (кандалы, часы, кадила). */
  chain(from, to, links, material, parent, linkR = 0.035) {
    const g = this.group(null, null, parent);
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const dir = b.clone().sub(a);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    for (let i = 0; i < links; i += 1) {
      const p = a.clone().addScaledVector(dir, (i + 0.5) / links);
      const link = this.torus(linkR, linkR * 0.32, 3, 6, Math.PI * 2, material, [p.x, p.y, p.z], null, g);
      link.quaternion.copy(quat);
      link.rotateY(i % 2 ? Math.PI / 2 : 0);
      link.scale.set(1, 1.5, 1);
    }
    return g;
  }

  // ---------------------------------------------------------------------------
  // Скелет-гуманоид. Точки крепления совпадают с прежними моделями, поэтому
  // анимации ходьбы/удара из NPC.js / Player.js работают без единой правки.
  // ---------------------------------------------------------------------------

  /**
   * Нога: пивот в тазобедренном суставе, сетка свисает вниз (−Y).
   * Возвращает группу; .foot — якорь у ступни.
   */
  leg(x, hipY, { thigh, shin, boot, knee = null, w = 0.2, d = 0.22, bootH = 0.22, toe = 0.12, flare = 1.0 } = {}, parent) {
    const pivot = this.group([x, hipY, 0], null, parent);
    const thighLen = hipY * 0.48;
    const shinLen = hipY - thighLen - bootH * 0.5;
    this.box(w, thighLen + 0.04, d, thigh, [0, -thighLen / 2, 0], null, pivot);
    this.box(w * 0.86, shinLen, d * 0.9, shin ?? thigh, [0, -thighLen - shinLen / 2, 0], null, pivot);
    if (knee) this.box(w * 1.06, 0.1, d * 0.6, knee, [0, -thighLen, -d * 0.36], [0.2, 0, 0], pivot);
    const bootMesh = this.box(w * 1.04 * flare, bootH, d + toe, boot ?? shin ?? thigh,
      [0, -hipY + bootH / 2, -toe / 2], null, pivot);
    pivot.foot = bootMesh;
    return pivot;
  }

  /**
   * Рука: пивот в плече, свисает вниз. .hand — якорь кисти (−0.62…−0.67),
   * в него крепится оружие (координаты как у старого тесака).
   */
  arm(x, shoulderY, { upper, fore, hand, cuff = null, w = 0.19, d = 0.2, len = 0.66, handR = 0.075, out = 0 } = {}, parent) {
    const pivot = this.group([x, shoulderY, 0], null, parent);
    const upperLen = len * 0.48;
    const foreLen = len - upperLen - handR;
    this.box(w, upperLen + 0.04, d, upper, [out * 0.3, -upperLen / 2, 0], null, pivot);
    this.box(w * 0.88, foreLen, d * 0.9, fore ?? upper, [out * 0.7, -upperLen - foreLen / 2, 0], null, pivot);
    if (cuff) this.box(w * 1.08, 0.08, d * 1.04, cuff, [out * 0.85, -upperLen - foreLen + 0.03, 0], null, pivot);
    const handAnchor = this.group([out, -len + handR * 0.4, 0], null, pivot);
    if (hand) this.box(handR * 1.5, handR * 1.7, handR * 1.5, hand, null, null, handAnchor);
    pivot.hand = handAnchor;
    return pivot;
  }

  /** Наплечник: скошенный гранёный купол. */
  pauldron(x, y, r, material, parent, trim = null) {
    const g = this.group([x, y, 0], [0, 0, x < 0 ? 0.35 : -0.35], parent);
    this.dome(r, 6, 2, Math.PI / 2, material, null, null, g, [1, 0.8, 1.05]);
    if (trim) this.torus(r * 0.98, 0.02, 3, 6, Math.PI * 2, trim, [0, 0.005, 0], [Math.PI / 2, 0, 0], g);
    return g;
  }
}

/**
 * ЗАПЕКАНИЕ: сливает статичные меши-потомки группы в один меш на материал.
 * Анимированные подгруппы (ноги/руки/голова) остаются отдельными — их
 * мы запекаем рекурсивно, но каждую в собственных координатах. Итог: вместо
 * 40–70 draw call'ов на персонажа — 8–15, что критично для стриминга патрулей.
 * Меши с userData.keep (анимируемые детали) не трогаем.
 */
export function bakeGroup(group) {
  const buckets = new Map();
  const toRemove = [];
  for (const child of group.children) {
    if (child.isMesh && !child.userData.keep && child.children.length === 0) {
      const list = buckets.get(child.material) ?? [];
      list.push(child);
      buckets.set(child.material, list);
    } else if (child.isGroup || child.isObject3D) {
      if (!child.isLight && !child.isMesh) bakeGroup(child);
    }
  }
  for (const [material, meshes] of buckets) {
    if (meshes.length < 2) continue;
    const geos = [];
    for (const mesh of meshes) {
      mesh.updateMatrix();
      let geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrix);
      // Оставляем общий набор атрибутов (position/normal/uv).
      for (const name of Object.keys(geo.attributes)) {
        if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
      }
      geos.push(geo);
      toRemove.push(mesh);
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `${group.name || 'part'}:${material.type}`;
    group.add(mesh);
  }
  for (const mesh of toRemove) {
    group.remove(mesh);
    mesh.geometry.dispose();
  }
  return group;
}
