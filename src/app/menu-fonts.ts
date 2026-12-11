import localFont from 'next/font/local'

/**
 * Extra fonts a store's side menu may use (Eddy, 2026-12-10: menu style per
 * store / store type; MENU_FONTS in src/lib/nav/menu-style.ts). Same source
 * as the app's own fonts: self-hosted latin woff2 from the Fontsource
 * packages, OFL licenses in ./fonts. preload: false — a browser downloads a
 * face only when a menu on screen uses it. Never used outside the menu.
 * next/font needs every option written out (no spread, no shared object).
 */
const inter = localFont({
  src: './fonts/inter-latin-wght-normal.woff2',
  variable: '--font-menu-inter',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  preload: false,
})
const montserrat = localFont({
  src: './fonts/montserrat-latin-wght-normal.woff2',
  variable: '--font-menu-montserrat',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  preload: false,
})
const nunito = localFont({
  src: './fonts/nunito-latin-wght-normal.woff2',
  variable: '--font-menu-nunito',
  weight: '200 1000',
  style: 'normal',
  display: 'swap',
  preload: false,
})
const raleway = localFont({
  src: './fonts/raleway-latin-wght-normal.woff2',
  variable: '--font-menu-raleway',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  preload: false,
})
const lora = localFont({
  src: './fonts/lora-latin-wght-normal.woff2',
  variable: '--font-menu-lora',
  weight: '400 700',
  style: 'normal',
  display: 'swap',
  preload: false,
  adjustFontFallback: 'Times New Roman',
})
const poppins = localFont({
  src: [
    { path: './fonts/poppins-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/poppins-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/poppins-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-menu-poppins',
  display: 'swap',
  preload: false,
})

const jost = localFont({
  src: './fonts/jost-latin-wght-normal.woff2',
  variable: '--font-menu-jost',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  preload: false,
})
const manrope = localFont({
  src: './fonts/manrope-latin-wght-normal.woff2',
  variable: '--font-menu-manrope',
  weight: '200 800',
  style: 'normal',
  display: 'swap',
  preload: false,
})
const outfit = localFont({
  src: './fonts/outfit-latin-wght-normal.woff2',
  variable: '--font-menu-outfit',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  preload: false,
})
const figtree = localFont({
  src: './fonts/figtree-latin-wght-normal.woff2',
  variable: '--font-menu-figtree',
  weight: '300 900',
  style: 'normal',
  display: 'swap',
  preload: false,
})

/** The class names that define the --font-menu-* variables (put on <html>). */
export const MENU_FONT_VARIABLES = [inter, montserrat, nunito, raleway, lora, poppins, jost, manrope, outfit, figtree]
  .map((f) => f.variable)
  .join(' ')
