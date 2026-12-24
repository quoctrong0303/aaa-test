'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Check, Layers, LayoutGrid, Sparkles } from 'lucide-react';

const HIGHLIGHTS = [
  {
    icon: Layers,
    title: 'App Router Ready',
    description:
      'Structured with Next.js App Router, TypeScript strict mode, and modular component folders.',
  },
  {
    icon: LayoutGrid,
    title: 'Tailwind CSS v4',
    description:
      'Configured with @tailwindcss/postcss and utility helpers for rapid, responsive layout work.',
  },
  {
    icon: Sparkles,
    title: 'Motion & Icons',
    description:
      'Pre-wired with motion/react transitions and Lucide icons so new views are ready immediately.',
  },
];

export default function StarterHero() {
  const [checked, setChecked] = useState(false);

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-between px-6 py-12 sm:px-10 lg:py-16">
      <header className="flex items-center justify-between border-b border-stone-200 pb-6">
        <span className="font-mono text-sm font-semibold tracking-tight text-stone-900">
          aaa-test
        </span>
        <span className="font-mono text-xs text-stone-500">
          Next.js App Router
        </span>
      </header>

      <section className="py-16 sm:py-24">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-2xl"
        >
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-stone-500">
            Workspace Ready
          </p>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight text-stone-950 sm:text-6xl">
            Start building in <span className="font-mono">aaa-test</span>.
          </h1>
          <p className="mt-6 text-base leading-relaxed text-stone-600 sm:text-lg">
            Your Next.js development environment is configured and serving on port
            3000. Describe the pages, data, or features you want to add next.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setChecked((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-stone-950 px-5 py-3 text-sm font-medium text-stone-50 transition-colors hover:bg-stone-800"
            >
              {checked ? (
                <>
                  <Check className="h-4 w-4" />
                  Interactivity Verified
                </>
              ) : (
                <>
                  Test Interaction
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="mt-16 grid gap-6 border-t border-stone-200 pt-10 sm:grid-cols-3"
        >
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="space-y-2.5">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-stone-200 bg-white text-stone-800">
                  <Icon className="h-4 w-4" />
                </div>
                <h2 className="text-sm font-semibold text-stone-900">
                  {item.title}
                </h2>
                <p className="text-sm leading-relaxed text-stone-600">
                  {item.description}
                </p>
              </div>
            );
          })}
        </motion.div>
      </section>

      <footer className="border-t border-stone-200 pt-6 font-mono text-xs text-stone-500">
        Edit app/page.tsx to begin customizing your application.
      </footer>
    </main>
  );
}
