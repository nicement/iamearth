import { defineConfig } from 'vite';

// CSP가 data: 이미지를 막는다. 작은 그림도 파일로 내보낸다
export default defineConfig({ build: { assetsInlineLimit: 0 } });
