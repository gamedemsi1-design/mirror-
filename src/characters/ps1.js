// FILE: src/characters/ps1.js
// Автономная копия PS1 vertex-jitter из Engine.applyPS1Effect — для галереи
// персонажей, которой не нужен весь движок (физика, композер, туман мира).
// Сетка 320 и ключ кэша такие же, как в игре: модель дрожит идентично.

export function applyPS1Effect(material) {
  if (!material || material.isSpriteMaterial || material.userData.ps1EffectApplied) return;
  material.userData.ps1EffectApplied = true;
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      /* glsl */`
      vec4 mvPosition = vec4(transformed, 1.0);
      #ifdef USE_BATCHING
        mvPosition = batchingMatrix * mvPosition;
      #endif
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;
      float ps1JitterGrid = 320.0;
      gl_Position.xyz /= gl_Position.w;
      gl_Position.xy = floor(gl_Position.xy * ps1JitterGrid) / ps1JitterGrid;
      gl_Position.xyz *= gl_Position.w;
      `,
    );
  };
  material.customProgramCacheKey = () => 'ps1-jitter-hd-v3';
  material.needsUpdate = true;
}
