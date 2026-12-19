import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Local `npm run dev` / `npm run preview` keep relative asset URLs (`./`).
// The GitHub Pages workflow sets VITE_BASE=/OnThePlay/ so project Pages can
// load JS, CSS, and public/data from https://jonancowitz.github.io/OnThePlay/.
export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [react(), tailwindcss()],
})
