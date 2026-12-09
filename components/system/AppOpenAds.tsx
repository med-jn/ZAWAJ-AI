'use client';
/**
 * components/system/AppOpenAds.tsx — يشغّل إعلان App Open (خامل إن لم يُضبط المعرّف).
 */
import { useEffect } from 'react';
import { initAppOpen } from '@/lib/services/AppOpenService';

export default function AppOpenAds() {
  useEffect(() => { initAppOpen(); }, []);
  return null;
}
