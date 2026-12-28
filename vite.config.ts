import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    define: {
      'import.meta.env.VITE_DHIYAMI_CLOUD_MODEL': JSON.stringify(
        process.env.DHIYAMI_CLOUD_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      ),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'react-router',
        'zustand',
        'recharts',
        'motion/react',
        'react-markdown',
        'remark-gfm',
        'remark-math',
        'rehype-highlight',
        'rehype-katex',
        'katex',
        'sonner',
        'clsx',
        'tailwind-merge',
        'class-variance-authority',
        '@base-ui/react/button',
        '@mediapipe/tasks-vision',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|react-router)[\\/]/ },
              { name: 'vendor-charts', test: /node_modules[\\/](recharts|d3-)/ },
              { name: 'vendor-markdown', test: /node_modules[\\/](react-markdown|remark-|rehype-|katex|highlight\.js|unified|micromark)/ },
              { name: 'vendor-mediapipe', test: /node_modules[\\/]@mediapipe[\\/]/ },
              { name: 'vendor-ui', test: /node_modules[\\/](lucide-react|motion|@base-ui|sonner)/ },
            ],
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
