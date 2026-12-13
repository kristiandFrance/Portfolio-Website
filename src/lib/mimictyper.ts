/**
 * Single source of truth for MimicTyper's public pages (/mimictyper/,
 * /mimictyper/download/, /mimictyper/pro/, /mimictyper/success/), the
 * header menu and the devlog banner: release files, links, prices, plan
 * features and the activation steps. Change a price or a link here and
 * every page follows.
 *
 * The app and its installer link to all four page addresses, so don't
 * rename them without telling the app side.
 */
import { withBase } from './site';

/**
 * Is Pro on general sale yet? While it is 'early-access', /mimictyper/pro/
 * shows a "rolling out" banner and labels each Pro feature that is not
 * marked `shipped` below as "Coming soon". Set to 'available' to hide the
 * banner (unshipped features still show their label).
 */
export type ProStatus = 'early-access' | 'available';
export const PRO_STATUS: ProStatus = 'available';

/**
 * ─── 0.3.0 SWITCH ──────────────────────────────────────────────────────
 * 0.3.0 (the redesign and the free 500-words-a-week limit) is prepared
 * but not released. While this is false the site keeps showing 0.2.0:
 * old screenshots, no weekly limit, no "What's new". Set it to true in the
 * same commit that copies the 0.3.0 files into public/downloads/, once
 * Kristian says 0.3.0 is out. RELEASE (version and hashes) and the new
 * terms and privacy text follow this switch on their own. Publish order from the
 * handoff: terms and privacy, then the exe and zip, then latest.json last
 * (one commit and push covers all three).
 * ────────────────────────────────────────────────────────────────────────
 */
export const V030_LIVE: boolean = false;

export const MIMICTYPER = {
  name: 'MimicTyper',
  pitch: 'Human-like typing for Word, Google Docs and any other app, and it can learn to type like you.',
  /* the source is private: never link a GitHub repo from the site */
  copyright: '© 2026 Kristian De France. All rights reserved. The free edition is free to use.',
  checkout: 'https://buy.polar.sh/polar_cl_Qoart2i4Q5HjhulBv1I0tP1qj2LpY4KObfCVb1JE25L',
  supportEmail: 'MimicTyper@kdfr.nz',
  priceMonthly: 'US$9.99',
  priceYearly: 'US$99.99',
  /* the same plans in New Zealand dollars; Polar shows each buyer their
     local price at checkout */
  priceMonthlyNz: 'NZ$14.99',
  priceYearlyNz: 'NZ$149.99',
  /* Polar's customer portal: cancel, change plan, free a PC */
  portal: 'https://polar.sh/mimictyper/portal',
  yearlySaving: 'save about 17%',
  maxPcs: 3,
  keyPrefix: 'MTPRO',
  offlineDays: 14,
  /* characters per run the free edition types in My style */
  freeMyStyleLimit: '1,000',
} as const;

/**
 * The current release. Files live in public/downloads/ and keep the same
 * names every version, so links never change: copy the new files over
 * the old ones and add the version's sizes and hashes to BUILDS below.
 * public/downloads/latest.json is the app's update manifest (0.2.0 and
 * later update themselves from it); it must ship in the same push as the
 * installer and zip it points to, never ahead of them.
 */
/**
 * Version, sizes and SHA-256 hashes of each build the site can offer.
 * The 0.3.0 values come from the 13 December handoff and were checked
 * against the files in Kristian's MimicTyper\dist folder.
 */
const BUILDS = {
  '0.2.0': {
    installer: { size: '3.4 MB', sha256: '6bf10f12e47672f9ab507c67b1963d0202e2dea69601e860863fecaad3f9c945' },
    portable: { size: '2.0 MB', sha256: '628a7e9e223be3199c7a169af55e28b28b5aca8a5117f1e533892d811b7b4670' },
  },
  '0.3.0': {
    installer: { size: '3.4 MB', sha256: 'f8b6675ff4d454d8c521215095c46ee1c0e7fa8b5604240e36739ecaf633448f' },
    portable: { size: '2.0 MB', sha256: '9004b234569d1dc2431520b5268036d812af1f8ac3a96c13aa23623aa4498121' },
  },
} as const;

/* the build the download page shows; follows the 0.3.0 switch, so the
   switch must only go on together with the 0.3.0 files */
const currentVersion = V030_LIVE ? '0.3.0' : '0.2.0';

export const RELEASE = {
  version: currentVersion,
  signed: false,
  /* versions before this one have no updater: their users reinstall once */
  firstSelfUpdating: '0.2.0',
  installer: {
    name: 'MimicTyper-Setup.exe',
    href: withBase('/downloads/MimicTyper-Setup.exe'),
    ...BUILDS[currentVersion].installer,
  },
  portable: {
    name: 'MimicTyper-Portable.zip',
    href: withBase('/downloads/MimicTyper-Portable.zip'),
    ...BUILDS[currentVersion].portable,
  },
  sums: {
    name: 'SHA256SUMS.txt',
    href: withBase('/downloads/SHA256SUMS.txt'),
  },
} as const;

/** What the free edition does: the cards on /mimictyper/ and
    the "Free" column of the comparison on /mimictyper/pro/. */
export const FREE_FEATURES = [
  {
    t: 'Human rhythm',
    d: 'Realistic key timing shaped by the keyboard: fast pairs, slow reaches, bursts, pauses and breaks. It still finishes at the speed you choose.',
  },
  {
    t: 'Typos that get fixed',
    d: 'The occasional slip, noticed and corrected a key or two later, the way a person does it.',
  },
  {
    t: 'Keeps your formatting',
    d: 'Bold, italic, underline and strikethrough, typed through each editor’s own shortcuts.',
  },
  {
    t: 'Any document, any app',
    d: 'Import .docx, .md, .html and .rtf, or paste from Word or Google Docs. Type into Word, Google Docs, LibreOffice or chat apps.',
  },
  {
    t: 'Preview and control',
    d: 'A live preview before anything is sent, and a small always-on-top panel with pause and stop hotkeys.',
  },
  {
    t: 'Learns your style',
    d: V030_LIVE
      ? 'A monkeytype-style Practice tab records your key timing locally and learns “My style”, so MimicTyper can type like you.'
      : 'A monkeytype-style Practice tab records your key timing locally and learns “My style”, so MimicTyper can type like you. Free runs in My style go up to 1,000 characters; the presets are unlimited.',
  },
];

/** The free edition's limit from 0.3.0, as one line for the pages. */
export const FREE_VS_PRO_LINE = 'Free: 500 words a week. Pro: unlimited.';

/** Pro add-ons. Set `shipped: false` on any that isn't in the app yet
    and its card on /mimictyper/pro/ shows "Coming soon". */
const FIRST_PRO_FEATURE = V030_LIVE
  ? {
      t: 'Unlimited typing',
      d: 'Type as much as you like into other apps. The free edition types up to 500 words a week, in any style, resetting every Monday. Preview is always free.',
      shipped: true,
    }
  : {
      t: 'Unlimited My style',
      d: 'Type whole documents in your own learned style. The free edition stops at 1,000 characters per run in My style.',
      shipped: true,
    };

export const PRO_FEATURES = [
  FIRST_PRO_FEATURE,
  {
    t: 'Typing coach',
    d: 'Drills built from your own weak letter pairs, slow keys and common mistakes, with progress tracking.',
    shipped: true,
  },
  {
    t: 'Real headings and lists',
    d: 'Applies real heading styles and bulleted or numbered lists in Word and Google Docs, instead of typing list markers.',
    shipped: true,
  },
  {
    t: 'Phone capture over Wi-Fi',
    d: 'Record typing on your phone and send it to MimicTyper over your local network. No files to move.',
    shipped: true,
  },
  {
    t: 'Recording mode',
    d: 'A keystroke overlay and frame capture for tutorials, screencasts and demos.',
    shipped: true,
  },
] as const;

/**
 * Planned Pro additions, shown on /mimictyper/pro/ as plans, not features:
 * no dates, no prices. Humaniser wording is fixed to this one line until
 * Kristian has checked the feature with Polar; don't expand it.
 */
export const PRO_COMING = [
  { t: 'Macros', d: 'Record a sequence of typing and actions once, then replay it with a hotkey.' },
  {
    t: 'Humaniser',
    d: 'Rewrites a passage in your own words, on your own computer, with no cloud service or outside AI company involved.',
  },
] as const;

/** What's new in 0.3.0, for /mimictyper/download/ once it's live. */
export const WHATS_NEW_030 = [
  {
    t: 'Free edition: 500 words a week',
    d: 'The free edition types up to 500 words a week into other apps, in any style, including My style. The count resets every Monday. Preview inside MimicTyper is always free and unlimited. If a text is longer than what’s left, it types the first part and tells you.',
  },
  { t: 'Pro: unlimited typing', d: 'Pro removes the weekly limit. Prices, checkout, activation and the 3-PC rule are unchanged.' },
  {
    t: 'A new look',
    d: 'One slim top bar with the Type, Practice and My style tabs; a bigger editor with its toolbar built in; a typing-style panel you can fold away, with presets as chips; a compact typing dock with Start, Preview and the time estimate; and a quieter status bar.',
  },
  { t: 'Coming soon in Pro', d: 'Macros and the Humaniser, listed in the app’s Pro window. No dates yet.' },
] as const;

/** The three steps from purchase to Pro, used on /pro/ and /success/. */
export const ACTIVATION_STEPS = [
  { t: 'Buy', d: 'Your licence key arrives by email from Polar.' },
  { t: 'Install', d: 'Install or update MimicTyper. Pro is already inside the same download.' },
  { t: 'Activate', d: 'Click ★ in the app, paste your key and click Activate.' },
] as const;

/** Base-aware URLs of the MimicTyper pages and media on this site. */
export const MT_PATHS = {
  product: withBase('/mimictyper/'),
  download: withBase('/mimictyper/download/'),
  pro: withBase('/mimictyper/pro/'),
  terms: withBase('/mimictyper/terms/'),
  privacy: withBase('/mimictyper/privacy/'),
  refunds: withBase('/mimictyper/refunds/'),
  writeup: withBase('/now/mimictyper/'),
  icon: withBase('/media/mimictyper/icon.png'),
} as const;

/** The Open Graph image shared by every MimicTyper page. */
export const MT_OG_IMAGE = {
  src: V030_LIVE ? '/media/mimictyper/type-v3.png' : '/media/mimictyper/preview-dark.png',
  alt: V030_LIVE
    ? 'MimicTyper in its dark theme: a large editor, the typing-style panel and the typing dock'
    : 'MimicTyper in its dark theme: a document in the live preview, typing-style sliders, and a pile of fallen letter tiles',
  width: V030_LIVE ? 1440 : 1280,
  height: V030_LIVE ? 900 : 800,
} as const;

/**
 * The screenshots the pages show, switched with V030_LIVE: the 0.2.0 set
 * until release, then the redesigned 0.3.0 set (the *-v3 files).
 */
export const SHOTS = V030_LIVE
  ? {
      dark: { f: 'type-v3.webp', w: 1440, h: 900, alt: 'MimicTyper 0.3.0 in its dark theme: one slim top bar with the Type, Practice and My style tabs, a large editor with its toolbar built in, the typing-style panel on the right and the typing dock with Start and Preview below' },
      light: { f: 'light-v3.webp', w: 1440, h: 900, alt: 'MimicTyper 0.3.0 in its light theme, with the same editor, typing-style panel and typing dock' },
      practice: { f: 'practice-v3.webp', w: 1440, h: 900, alt: 'The Practice tab: a minimal typing test with time and word-count options above the words to type' },
      myStyle: { f: 'mystyle-v3.webp', w: 1440, h: 900, alt: 'The My style page: tests, keystrokes, average and best speed, accuracy, a list of typing quirks, a keyboard speed heat map and correction habits' },
      extra: { f: 'collapsed-v3.webp', w: 1440, h: 900, alt: 'MimicTyper with the typing-style panel folded away, leaving the editor almost the full width of the window' },
    }
  : {
      dark: { f: 'preview-dark.webp', w: 1280, h: 800, alt: 'MimicTyper in its dark theme: a document in the live preview on the left, typing-style sliders on the right, and a pile of fallen letter tiles along the bottom' },
      light: { f: 'preview-light.webp', w: 1280, h: 800, alt: 'MimicTyper in its light theme, previewing a formatted document with the typing settings beside it' },
      practice: { f: 'practice.webp', w: 1280, h: 800, alt: 'The Practice tab: a minimal typing test with the words to type and a live speed readout' },
      myStyle: { f: 'my-style.webp', w: 1280, h: 800, alt: 'The My style page: typing speed, accuracy, a list of typing quirks, a keyboard speed heat map and correction habits' },
      extra: { f: 'compact-panel.webp', w: 400, h: 176, alt: 'The compact always-on-top panel MimicTyper shows while typing, with progress, pause and stop' },
    };

/**
 * Returns the base-aware URL of a MimicTyper screenshot in
 * public/media/mimictyper/.
 */
export function MtMedia(fileName: string): string {
  return withBase(`/media/mimictyper/${fileName}`);
}

/* Screenshots that keep their old file names but have a 0.3.0 copy in
   public/media/mimictyper/v030/. The old files stay in place until the
   switch goes on, so the live site never shows the unreleased look. */
const V030_COPIES = new Set([
  'preview-dark.webp',
  'preview-light.webp',
  'my-style.webp',
  'practice-results.webp',
  'compact-panel.webp',
]);

/**
 * Like MtMedia, but returns the 0.3.0 copy of a screenshot once V030_LIVE
 * is on, for the images that kept their file names (devlog figures and the
 * /now card). Files without a 0.3.0 copy are returned unchanged.
 */
export function MtShot(fileName: string): string {
  return V030_LIVE && V030_COPIES.has(fileName) ? MtMedia(`v030/${fileName}`) : MtMedia(fileName);
}

/** The compact panel shrank from 176px to 157px tall in 0.3.0. */
export const COMPACT_PANEL_H = V030_LIVE ? 157 : 176;
