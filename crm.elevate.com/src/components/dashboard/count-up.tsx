'use client';

import { useEffect, useState } from 'react';

export function CountUp({ value, suffix = '' }: { value: number; suffix?: string }) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let start: number | undefined;

    const tick = (time: number) => {
      start ??= time;
      const progress = Math.min((time - start) / 800, 1);
      setDisplay(Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    const finish = () => {
      if (preference.matches) {
        cancelAnimationFrame(frame);
        setDisplay(value);
      }
    };

    if (preference.matches) setDisplay(value);
    else frame = requestAnimationFrame(tick);
    preference.addEventListener('change', finish);
    return () => {
      cancelAnimationFrame(frame);
      preference.removeEventListener('change', finish);
    };
  }, [value]);

  return (
    <span>
      <span className="sr-only">{value}{suffix}</span>
      <span aria-hidden="true">{display}{suffix}</span>
    </span>
  );
}
