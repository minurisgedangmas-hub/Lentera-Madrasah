import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';

export function InteractiveKineticText({
  text,
  className = '',
  wordClassName = '',
  delayOffset = 0,
}: {
  text: string;
  className?: string;
  wordClassName?: string;
  delayOffset?: number;
}) {
  const words = useMemo(() => text.trim().split(/\s+/).filter(Boolean), [text]);

  return (
    <span className={`inline-flex flex-wrap gap-x-[0.28em] gap-y-0.5 ${className}`}>
      {words.map((word, idx) => (
        <motion.span
          key={`${word}_${idx}`}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -4, scale: 1.12 }}
          whileTap={{ scale: 0.92 }}
          transition={{
            duration: 0.26,
            delay: delayOffset + idx * 0.04,
            ease: [0.16, 1, 0.3, 1],
          }}
          className={`inline-block cursor-default select-none transition-colors duration-150 ${wordClassName}`}
        >
          {word}
        </motion.span>
      ))}
    </span>
  );
}

export function AnimatedMetricValue({
  value,
  formatter,
  durationMs = 550,
}: {
  value: number;
  formatter?: (val: number) => string;
  durationMs?: number;
}) {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState(safeTarget);
  const prevValueRef = useRef(0);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setDisplayValue(safeTarget);
      prevValueRef.current = safeTarget;
      return;
    }

    const startValue = prevValueRef.current;
    const diff = safeTarget - startValue;
    if (diff === 0) {
      setDisplayValue(safeTarget);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out curve
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startValue + diff * eased);
      setDisplayValue(current);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplayValue(safeTarget);
        prevValueRef.current = safeTarget;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs]);

  return <>{formatter ? formatter(displayValue) : displayValue.toLocaleString('id-ID')}</>;
}
