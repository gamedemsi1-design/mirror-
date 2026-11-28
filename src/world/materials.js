// FILE: src/world/materials.js
// Общие материалы и пиксельные текстуры мира (вынесены из ChunkManager, чтобы
// витрина пропсов world.html рисовала их ровно так же, как игра).
//
// НОВОЕ: vc / vcGlow — материалы для пропсов с ВЕРТЕКСНЫМИ ЦВЕТАМИ
// (src/world/props.js): белая база, весь цвет — в геометрии. crystal и cage
// тоже переведены на вертексные цвета (градиент призм, ржавчина прутьев).

import * as THREE from 'three';

/**
 * @param {{createPixelTexture: Function, applyPS1Effect: Function}} engine
 * @returns {{textures: object, materials: object}}
 */
export function createWorldMaterials(engine, { worldSeed, chunkSize }) {
  // Земля: тёмный камень с прожилками гнили. Крупный рисунок делают vertex
  // colors (шахматные клетки, болота) — текстуре достаточно микродетали.
  const groundTexture = engine.createPixelTexture(32, 32, (ctx, width, height) => {
    ctx.fillStyle = '#4a3c52';
    ctx.fillRect(0, 0, width, height);
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const tone = 58 + Math.floor(((x * 7 + y * 13 + worldSeed) % 23) - 11);
        ctx.fillStyle = `rgb(${tone + 14}, ${tone}, ${tone + 20})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    ctx.fillStyle = 'rgba(20, 40, 18, 0.5)';
    for (let i = 0; i < 14; i += 1) {
      ctx.fillRect((i * 89) % width, (i * 53) % height, 2 + (i % 4), 1);
    }
  }, { repeat: true });
  groundTexture.repeat.set(chunkSize / 4, chunkSize / 4);

  const capTexture = engine.createPixelTexture(16, 16, (ctx, width, height) => {
    ctx.fillStyle = '#6b2a83';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#c76cf3';
    ctx.fillRect(2, 2, 3, 3);
    ctx.fillRect(10, 3, 2, 2);
    ctx.fillRect(6, 8, 3, 3);
    ctx.fillStyle = '#baff72';
    ctx.fillRect(4, 11, 2, 2);
    ctx.fillRect(13, 9, 1, 2);
  }, { repeat: true });

  // МОСТЫ ИЗ КАРТ: рубашка «бубнового туза» — грязно-белое поле, грубый
  // красный ромб в центре, тёмная кайма. 32x48, nearest-фильтр: с двух
  // метров пиксели читаются как потёртая печать.
  const cardTexture = engine.createPixelTexture(32, 48, (ctx, width, height) => {
    // БАГ-ФИКС №36: поле ВОЗВРАЩЕНО к слоновой кости #ddd4c2 — №22 пережал
    // затемнение, и мост стал блекло-желтоватым. Засвет же шёл не от базы,
    // а от эмиссии материала и резания плит друг друга (№22): их фикс живёт
    // отдельно, поэтому честная яркая карта снова безопасна.
    ctx.fillStyle = '#ddd4c2';
    ctx.fillRect(0, 0, width, height);
    // потёртости поля
    ctx.fillStyle = '#c4b8a2';
    for (let i = 0; i < 26; i += 1) {
      ctx.fillRect((i * 89) % width, (i * 53) % height, 1 + (i % 3), 1);
    }
    // грубый ромб из горизонтальных полос
    ctx.fillStyle = '#a3232e';
    const cx = width / 2;
    const cy = height / 2;
    for (let row = -9; row <= 9; row += 1) {
      const half = Math.max(1, 9 - Math.abs(row));
      ctx.fillRect(cx - half, cy + row, half * 2, 1);
    }
    // кайма
    ctx.fillStyle = '#6e5a4c';
    ctx.fillRect(0, 0, width, 2);
    ctx.fillRect(0, height - 2, width, 2);
    ctx.fillRect(0, 0, 2, height);
    ctx.fillRect(width - 2, 0, 2, height);
  });

  const materials = {
    ground: new THREE.MeshLambertMaterial({
      map: groundTexture,
      vertexColors: true,
      flatShading: true, // грани рельефа читаются как рубленый PSX-ландшафт
    }),
    cap: new THREE.MeshStandardMaterial({
      map: capTexture,
      color: 0xef8cff,
      emissive: 0x8f25b8,
      // >= 1.2, чтобы шляпки пробивали линейный bloom-threshold 0.85 из Engine.js.
      emissiveIntensity: 1.5,
      roughness: 0.8,
      flatShading: true,
    }),
    // Игральная карта: лёгкая эмиссия, чтобы мост читался над чёрной бездной
    // даже там, куда не дотягиваются точечные огни.
    // БАГ-ФИКС №36: color-множитель обратно в белый (№22 им и «желтил»
    // карты); противозасвет держится на срезанной вдвое эмиссии №22 —
    // именно она, а не база текстуры, давала горячий блик под солнцем.
    card: new THREE.MeshLambertMaterial({
      map: cardTexture,
      color: 0xffffff,
      emissive: 0x161013,
      flatShading: true,
    }),
    // Великое Зеркало: то же псевдоотражающее стекло, что в старой тюрьме —
    // metalness + emissive вместо дорогого RT-отражения. Яркая эмиссия
    // пробивает bloom-порог: зеркала видно издалека, как маяки.
    mirror: new THREE.MeshStandardMaterial({
      color: 0xa4b9ef,
      emissive: 0x4a2f8f,
      emissiveIntensity: 1.35,
      metalness: 0.92,
      roughness: 0.18,
      flatShading: true,
    }),

    // --- СПРИНТ 3: БИОМЫ ---
    // Плачущий Лес: угольные стволы и кровавые кроны. Лёгкая эмиссия крон
    // подкармливает bloom — лес светится изнутри, как открытая рана.
    treeCrown: new THREE.MeshStandardMaterial({
      color: 0x8f1622,
      emissive: 0x5a0a12,
      emissiveIntensity: 0.55,
      roughness: 0.85,
      flatShading: true,
    }),
    // Сундук-клетка: живая — ржавое железо; вскрытая — обгорелый лом.
    cage: new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true }),
    cageBroken: new THREE.MeshLambertMaterial({ color: 0x141010, wireframe: true, flatShading: true }),
    // «Сердце» клетки: светящаяся приманка, гаснет при вскрытии.
    cageHeart: new THREE.MeshBasicMaterial({ color: 0xffd9f2 }),

    // --- RPG: НОВЫЕ БИОМЫ ---
    // Кристальная Пустошь: ледяное стекло со слабым свечением (bloom-маяки).
    crystal: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true, // градиент призм зашит в геометрию друз (props.js)
      emissive: 0x2f5f9f,
      emissiveIntensity: 0.85,
      roughness: 0.15,
      metalness: 0.35,
      flatShading: true,
    }),
    // Светящаяся спора: самосветящийся MeshBasic — видно за десятки метров.
    sporeGlow: new THREE.MeshBasicMaterial({ color: 0xb6ffa9 }),
    // ПРОПСЫ С ВЕРТЕКСНЫМИ ЦВЕТАМИ (src/world/props.js): весь цвет — в
    // геометрии, поэтому один материал обслуживает грибы, скалы, кости, стволы,
    // шестерни, трубы, руины, дома и рамы зеркал.
    vc: new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true }),
    // Светящиеся детали (окна, кровавые слёзы, угли, свечи) — пробивают bloom.
    vcGlow: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }),
  };
  for (const key in materials) engine.applyPS1Effect(materials[key]);

  return { textures: { ground: groundTexture, cap: capTexture, card: cardTexture }, materials };
}
