// Tiny concurrency limiter so ffmpeg doesn't get hammered.
export function createQueue(concurrency = 2) {
  let active = 0;
  const waiting = [];

  const next = () => {
    if (active >= concurrency || waiting.length === 0) return;
    active++;
    const { task, resolve, reject } = waiting.shift();
    task()
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };

  return {
    add: (task) =>
      new Promise((resolve, reject) => {
        waiting.push({ task, resolve, reject });
        next();
      }),
    get size() {
      return waiting.length + active;
    },
  };
}
