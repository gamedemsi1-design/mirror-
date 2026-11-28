import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    // Внешний предпросмотр платформы (e2b-прокси) — без allowlist dev-сервер
    // отклоняет запросы с таким Host-заголовком.
    allowedHosts: ['.e2b.app', 'localhost', '127.0.0.1'],
  },
  build: {
    rollupOptions: {
      // Две страницы: сама игра и галерея 3D-моделей персонажей.
      input: {
        main: resolve(__dirname, 'index.html'),
        characters: resolve(__dirname, 'characters.html'),
        world: resolve(__dirname, 'world.html'),
      },
    },
  },
});
