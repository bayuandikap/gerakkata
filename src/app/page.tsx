export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-12">
      <span className="mb-4 inline-flex w-fit items-center rounded-full border border-sky-400/30 bg-sky-400/10 px-3 py-1 text-xs font-bold tracking-widest text-sky-300 uppercase">
        GerakKata · Milestone 1
      </span>
      <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
        Satu ide, jadi video yang bergerak.
      </h1>
      <p className="mt-5 text-lg leading-relaxed text-slate-300">
        Rancangan antarmuka Bahasa Indonesia untuk pembuat video motion-graphics bernarasi.
        Formulir input, editor storyboard, dan pratinjau akan hadir di milestone berikutnya.
      </p>
      <div className="mt-8 rounded-xl border border-slate-800 bg-slate-900/70 p-5 text-sm text-slate-400">
        Toolchain aktif: Next.js + TypeScript + Tailwind, SQLite + Prisma, HyperFrames + GSAP, FFmpeg.
      </div>
    </main>
  );
}
