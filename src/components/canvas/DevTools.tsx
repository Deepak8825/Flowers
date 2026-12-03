'use client';

import { Perf } from 'r3f-perf';
import { Leva } from 'leva';

export function DevToolsCanvas() {
  if (process.env.NODE_ENV !== 'development') return null;
  return <Perf position="top-left" minimal={false} showGraph={true} />;
}

export function DevToolsPanel() {
  if (process.env.NODE_ENV !== 'development') return null;
  return <Leva collapsed />;
}
