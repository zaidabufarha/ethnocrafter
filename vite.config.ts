import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // pipeline/ holds ~100k dataset images and Python envs; watching them stalls the dev server
  server: { watch: { ignored: ['**/pipeline/**'] } },
})
