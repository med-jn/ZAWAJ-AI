'use client';
/** شاشة تحميل موحّدة بهوية التطبيق (تتبع الثيم) */
export default function BrandLoader({ label }: { label?: string }) {
  return (
    <div style={{
      minHeight: '100dvh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 22,
      background: 'var(--bg-main, #080008)', color: 'var(--text-main, #fff)',
      fontFamily: 'var(--font-cairo, Cairo, sans-serif)',
    }}>
      <div style={{ fontSize: 30, fontWeight: 900, letterSpacing: '0.15em', direction: 'ltr' }}>
        <span style={{ color: 'var(--color-primary, #C084FC)' }}>ZAWAJ</span>{' '}
        <span style={{ color: '#D4AF37' }}>AI</span>
      </div>
      <div style={{ width: 120, height: 3, borderRadius: 3, overflow: 'hidden', background: 'rgba(255,255,255,0.12)' }}>
        <div style={{ width: '40%', height: '100%', borderRadius: 3, background: 'var(--color-primary, #C084FC)', animation: 'zbl 1.2s ease-in-out infinite' }} />
      </div>
      {label && <p style={{ margin: 0, fontSize: 15, opacity: 0.85 }}>{label}</p>}
      <style>{`@keyframes zbl{0%{transform:translateX(-120%)}100%{transform:translateX(300%)}}`}</style>
    </div>
  );
}
