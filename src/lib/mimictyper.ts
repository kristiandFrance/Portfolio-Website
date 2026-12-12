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
 * the old ones and update `version`, the sizes and the hashes here.
 * public/downloads/latest.json is the app's update manifest (0.2.0 and
 * later update themselves from it); it must ship in the same push as the
 * installer and zip it points to, never ahead of them.
 */
export const RELEASE = {
  version: '0.2.0',
  signed: false,
  /* versions before this one have no updater: their users reinstall once */
  firstSelfUpdating: '0.2.0',
  installer: {
    name: 'MimicTyper-Setup.exe',
    href: withBase('/downloads/MimicTyper-Setup.exe'),
    size: '3.4 MB',
    sha256: '6bf10f12e47672f9ab507c67b1963d0202e2dea69601e860863fecaad3f9c945',
  },
  portable: {
    name: 'MimicTyper-Portable.zip',
    href: withBase('/downloads/MimicTyper-Portable.zip'),
    size: '2.0 MB',
    sha256: '628a7e9e223be3199c7a169af55e28b28b5aca8a5117f1e533892d811b7b4670',
  },
  sums: {
    name: 'SHA256SUMS.txt',
    href: withBase('/downloads/SHA256SUMS.txt'),
  },
} as const;

/** What the free, open-source app does: the cards on /mimictyper/ and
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
    d: 'A monkeytype-style Practice tab records your key timing locally and learns “My style”, so MimicTyper can type like you. Free runs in My style go up to 1,000 characters; the presets are unlimited.',
  },
] as const;

/** Pro add-ons. Set `shipped: false` on any that isn't in the app yet
    and its card on /mimictyper/pro/ shows "Coming soon". */
export const PRO_FEATURES = [
  {
    t: 'Unlimited My style',
    d: 'Type whole documents in your own learned style. The free edition stops at 1,000 characters per run in My style.',
    shipped: true,
  },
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
  src: '/media/mimictyper/preview-dark.png',
  alt: 'MimicTyper in its dark theme: a document in the live preview, typing-style sliders, and a pile of fallen letter tiles',
  width: 1280,
  height: 800,
} as const;

/**
 * Returns the base-aware URL of a MimicTyper screenshot in
 * public/media/mimictyper/.
 */
export function MtMedia(fileName: string): string {
  return withBase(`/media/mimictyper/${fileName}`);
}
