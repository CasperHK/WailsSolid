import { defineConfig } from '@rsbuild/core';
import { pluginSolid } from '@rsbuild/plugin-solid';

export default defineConfig({
  plugins: [pluginSolid()],
  html: {
    template: './index.html',
  },
  output: {
    distPath: {
      root: 'dist',
    },
  },
});
