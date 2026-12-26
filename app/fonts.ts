import localFont from 'next/font/local';

/**
 * LCP weight (600) stays self-hosted in public/fonts + critical.css.
 * One CSS variable per family. Subset faces share that family and do not set it again.
 * size-adjusted Arial fallback stays on the latin face.
 */

const geistCyrillicExt = localFont({
  src: [
    {
      path: '../vendor/fonts/geist/move-geist-400-700--00--gyByhwUxId8gMEwRGFWNOITddY4.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/geist/move-geist-400-700--05--gyByhwUxId8gMEwRGFWNOITddY4.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistLocal' },
    { prop: 'unicode-range', value: 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F' },
  ],
});

const geistCyrillic = localFont({
  src: [
    {
      path: '../vendor/fonts/geist/move-geist-400-700--01--gyByhwUxId8gMEwYGFWNOITddY4.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/geist/move-geist-400-700--06--gyByhwUxId8gMEwYGFWNOITddY4.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistLocal' },
    { prop: 'unicode-range', value: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116' },
  ],
});

const geistVietnamese = localFont({
  src: [
    {
      path: '../vendor/fonts/geist/move-geist-400-700--02--gyByhwUxId8gMEwTGFWNOITddY4.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/geist/move-geist-400-700--07--gyByhwUxId8gMEwTGFWNOITddY4.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistLocal' },
    { prop: 'unicode-range', value: 'U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB' },
  ],
});

const geistLatinExt = localFont({
  src: [
    {
      path: '../vendor/fonts/geist/move-geist-400-700--03--gyByhwUxId8gMEwSGFWNOITddY4.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/geist/move-geist-400-700--08--gyByhwUxId8gMEwSGFWNOITddY4.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistLocal' },
    { prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' },
  ],
});

const geistSans = localFont({
  src: [
    {
      path: '../vendor/fonts/geist/move-geist-400-700--04--gyByhwUxId8gMEwcGFWNOITd.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/geist/move-geist-400-700--09--gyByhwUxId8gMEwcGFWNOITd.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: 'Arial',
  fallback: ['system-ui', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
  variable: '--font-geist-sans',
  declarations: [
    { prop: 'font-family', value: '__MoveGeistLocal' },
    { prop: 'unicode-range', value: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
  ],
});

const geistMonoCyrillicExt = localFont({
  src: [
    {
      path: '../vendor/fonts/geist-mono/move-geist-mono-400--00--or3yQ6H-1_WfwkMZI_qYPLs1a-t7PU0AbeE9KK5Z5Cl4PuCTfNjENg.woff2',
      weight: '400',
      style: 'normal',
    },
  ],
  display: 'optional',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistMonoLocal' },
    { prop: 'unicode-range', value: 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F' },
  ],
});

const geistMonoCyrillic = localFont({
  src: [
    {
      path: '../vendor/fonts/geist-mono/move-geist-mono-400--01--or3yQ6H-1_WfwkMZI_qYPLs1a-t7PU0AbeE9KK5Q5Cl4PuCTfNjENg.woff2',
      weight: '400',
      style: 'normal',
    },
  ],
  display: 'optional',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistMonoLocal' },
    { prop: 'unicode-range', value: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116' },
  ],
});

const geistMonoSymbols2 = localFont({
  src: [
    {
      path: '../vendor/fonts/geist-mono/move-geist-mono-400--02--or3yQ6H-1_WfwkMZI_qYPLs1a-t7PU0AbeE9KK7uxQxXEOybbMn9D_c.woff2',
      weight: '400',
      style: 'normal',
    },
  ],
  display: 'optional',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistMonoLocal' },
    { prop: 'unicode-range', value: 'U+2000-2001, U+2004-2008, U+200A, U+23B8-23BD, U+2500-259F' },
  ],
});

const geistMonoVietnamese = localFont({
  src: [
    {
      path: '../vendor/fonts/geist-mono/move-geist-mono-400--03--or3yQ6H-1_WfwkMZI_qYPLs1a-t7PU0AbeE9KK5b5Cl4PuCTfNjENg.woff2',
      weight: '400',
      style: 'normal',
    },
  ],
  display: 'optional',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistMonoLocal' },
    { prop: 'unicode-range', value: 'U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB' },
  ],
});

const geistMonoLatinExt = localFont({
  src: [
    {
      path: '../vendor/fonts/geist-mono/move-geist-mono-400--04--or3yQ6H-1_WfwkMZI_qYPLs1a-t7PU0AbeE9KK5a5Cl4PuCTfNjENg.woff2',
      weight: '400',
      style: 'normal',
    },
  ],
  display: 'optional',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveGeistMonoLocal' },
    { prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' },
  ],
});

const geistMono = localFont({
  src: [
    {
      path: '../vendor/fonts/geist-mono/move-geist-mono-400--05--or3yQ6H-1_WfwkMZI_qYPLs1a-t7PU0AbeE9KK5U5Cl4PuCTfNg.woff2',
      weight: '400',
      style: 'normal',
    },
  ],
  display: 'optional',
  preload: false,
  adjustFontFallback: 'Arial',
  fallback: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
  variable: '--font-geist-mono',
  declarations: [
    { prop: 'font-family', value: '__MoveGeistMonoLocal' },
    { prop: 'unicode-range', value: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
  ],
});

const interCyrillicExt = localFont({
  src: [
    {
      path: '../vendor/fonts/inter/move-inter-400-600--00--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2JL7W0Q5n-wU.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/inter/move-inter-400-600--07--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2JL7W0Q5n-wU.woff2',
      weight: '600',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveInterLocal' },
    { prop: 'unicode-range', value: 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F' },
  ],
});

const interCyrillic = localFont({
  src: [
    {
      path: '../vendor/fonts/inter/move-inter-400-600--01--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa0ZL7W0Q5n-wU.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/inter/move-inter-400-600--08--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa0ZL7W0Q5n-wU.woff2',
      weight: '600',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveInterLocal' },
    { prop: 'unicode-range', value: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116' },
  ],
});

const interGreekExt = localFont({
  src: [
    {
      path: '../vendor/fonts/inter/move-inter-400-600--02--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2ZL7W0Q5n-wU.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/inter/move-inter-400-600--09--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2ZL7W0Q5n-wU.woff2',
      weight: '600',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveInterLocal' },
    { prop: 'unicode-range', value: 'U+1F00-1FFF' },
  ],
});

const interGreek = localFont({
  src: [
    {
      path: '../vendor/fonts/inter/move-inter-400-600--03--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1pL7W0Q5n-wU.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/inter/move-inter-400-600--10--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1pL7W0Q5n-wU.woff2',
      weight: '600',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveInterLocal' },
    { prop: 'unicode-range', value: 'U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF' },
  ],
});

const interVietnamese = localFont({
  src: [
    {
      path: '../vendor/fonts/inter/move-inter-400-600--04--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2pL7W0Q5n-wU.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/inter/move-inter-400-600--11--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa2pL7W0Q5n-wU.woff2',
      weight: '600',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveInterLocal' },
    { prop: 'unicode-range', value: 'U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB' },
  ],
});

const interLatinExt = localFont({
  src: [
    {
      path: '../vendor/fonts/inter/move-inter-400-600--05--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7W0Q5n-wU.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/inter/move-inter-400-600--12--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7W0Q5n-wU.woff2',
      weight: '600',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: 'font-family', value: '__MoveInterLocal' },
    { prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' },
  ],
});

const interUi = localFont({
  src: [
    {
      path: '../vendor/fonts/inter/move-inter-400-600--06--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7W0Q5nw.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../vendor/fonts/inter/move-inter-400-600--13--UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7W0Q5nw.woff2',
      weight: '600',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: 'Arial',
  fallback: ['system-ui', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
  variable: '--font-inter',
  declarations: [
    { prop: 'font-family', value: '__MoveInterLocal' },
    { prop: 'unicode-range', value: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
  ],
});

// Class names keep the subset @font-face rules in this module. They are not rendered.
const vendoredSubsetFaces = [geistCyrillicExt.className, geistCyrillic.className, geistVietnamese.className, geistLatinExt.className, geistMonoCyrillicExt.className, geistMonoCyrillic.className, geistMonoSymbols2.className, geistMonoVietnamese.className, geistMonoLatinExt.className, interCyrillicExt.className, interCyrillic.className, interGreekExt.className, interGreek.className, interVietnamese.className, interLatinExt.className].join('');

export const siteFontVariables = [geistSans.variable, geistMono.variable, interUi.variable].join(' ');

if (vendoredSubsetFaces.length === 0) {
  throw new Error('Vendored font subset faces are missing.');
}
