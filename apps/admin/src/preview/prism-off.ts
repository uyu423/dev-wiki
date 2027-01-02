// Astro's markdown package brings Prism along. In a worker Prism answers every message as if it were meant for it,
// unless it finds this before it starts. The wiki colours code with Shiki.
Object.assign(globalThis, { Prism: { manual: true, disableWorkerMessageHandler: true } });
