'use client';

import dynamic from 'next/dynamic';

const GardenExperience = dynamic(() => import('@/components/GardenExperience'), {
  ssr: false,
  loading: () => (
    <main
      style={{
        width: '100vw',
        height: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: '#050914',
        color: '#9fb0cc',
        fontSize: '0.9rem',
      }}
    >
      Loading Enchanted…
    </main>
  ),
});

export default function HomePage() {
  return <GardenExperience />;
}
