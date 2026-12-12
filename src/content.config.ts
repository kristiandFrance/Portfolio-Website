import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

/**
 * One source for project content: the cards on the front page and the
 * /work/* case-study pages both render from these entries.
 */
const work = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/work' }),
  schema: z.object({
    title: z.string(),
    /** mono meta line, e.g. "UNITY PLUGIN · C# · SOLO" */
    meta: z.string(),
    /** card body — two sentences max */
    blurb: z.string(),
    /** sub-detail revealed when the card subdivides */
    detail: z.array(z.string()),
    order: z.number(),
    /** render as a card in the Projects section */
    card: z.boolean().default(false),
    /** render a /work/<id> case-study page from the markdown body */
    caseStudy: z.boolean().default(false),
    /** external link shown on the card (label + href) */
    link: z
      .object({ label: z.string(), href: z.string().url() })
      .optional(),
    /** figures rendered after the case-study prose; src is base-relative
        into public/, e.g. "/media/foo.webp" */
    media: z
      .array(
        z.object({
          src: z.string(),
          alt: z.string(),
          caption: z.string(),
          width: z.number(),
          height: z.number(),
          span2: z.boolean().default(false),
        })
      )
      .optional(),
  }),
});

/**
 * What Kristian is building right now: the /now/ page lists these, the
 * first (lowest order) as the featured project. A project with a bespoke
 * write-up page names it in `writeup`.
 */
const now = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/now' }),
  schema: z.object({
    title: z.string(),
    /** one sentence: what it is */
    pitch: z.string(),
    /** a short paragraph under the pitch */
    summary: z.string(),
    /** e.g. "v0.1.0 · public release" */
    status: z.string(),
    order: z.number(),
    /** technical metadata, rendered as label/value rows */
    facts: z.array(z.object({ label: z.string(), value: z.string() })),
    /** a genuine screenshot, base-relative into public/ */
    shot: z
      .object({ src: z.string(), alt: z.string(), caption: z.string(), width: z.number(), height: z.number() })
      .optional(),
    /** base-relative path of the project's write-up page, if it has one */
    writeup: z.string().optional(),
    repo: z.string().url().optional(),
    /** href is a full URL or a base-relative site path, e.g. "/mimictyper/download/" */
    download: z.object({ label: z.string(), href: z.string() }).optional(),
  }),
});

export const collections = { work, now };
