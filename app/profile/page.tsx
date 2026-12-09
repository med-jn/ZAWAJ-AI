'use client';
/**
 * 📁 app/profile/page.tsx — ZAWAJ AI v2
 * ✅ يستخدم CropModal المشترك من onboarding (لا تكرار كود)
 * ✅ فحص Gemini للصورة قبل الرفع
 * ✅ تنظيف URL.createObjectURL (memory leak)
 * ✅ ضغط الصورة عبر دالة محلية موحّدة
 * ✅ logout يُلغي FCM tokens قبل الخروج
 */

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Edit3, Camera, MapPin,
  GraduationCap, Briefcase, Star, Baby, Moon, Home,
  Users, BookOpen, ShieldCheck, Smile, Ruler, Activity,
  Flame, Globe, HandHeart, LogOut,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase/client';
import { logout  } from '@/lib/auth/logout';
import { moderateImage } from '@/lib/moderate';
import {
  COMMITTED_LEVELS,
  getMaritalLabel, getEducationLabel, getReligiousLabel, getHousingLabel,
  READINESS_LEVEL_NOW,
} from '@/constants/constants';
import { getSpecialtyLabel } from '@/constants/occupations';
import CropModal from '@/components/onboarding/CropModal';

function getOnlineStatus(last?: string, gender?: string) {
  const f = gender === 'female';
  return { text: f ? '' : '', color: 'var(--text-tertiary)' };
}

function Row({ icon, label, value }: {
  icon: React.ReactNode; label: string; value?: string | number | null;
}) {
  if (!value && value !== 0) return null;
  return (
    <div dir="rtl" style={{
      display: 'flex', alignItems: 'center', gap: 'var(--sp-3)',
      padding: 'var(--sp-2) 0', borderBottom: '1px solid var(--glass-border)',
    }}>
      <span style={{ color: 'var(--color-primary)', opacity: 0.75, flexShrink: 0, display: 'flex' }}>{icon}</span>
      <span style={{ color: 'var(--text-tertiary)', flexShrink: 0, fontSize: 'var(--text-xs)', minWidth: 90 }}>{label}</span>
      <span style={{ color: 'var(--text-main)', fontWeight: 700, fontSize: 'var(--text-sm)', flex: 1, textAlign: 'right', lineHeight: 'var(--lh-snug)' }}>{value}</span>
    </div>
  );
}

function Block({ title, icon, children }: {
  title: string; icon: React.ReactNode; children: React.ReactNode;
}) {
  const kids = Array.isArray(children)
    ? (children as any[]).flat().filter(Boolean)
    : [children].filter(Boolean);
  if (!kids.length) return null;
  return (
    <div style={{
      marginBottom: 'var(--sp-3)', borderRadius: 'var(--radius-md)',
      overflow: 'hidden', background: 'var(--glass-bg)', border: '1px solid var(--glass-border)',
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 'var(--sp-2)',
        padding: 'var(--sp-3) var(--sp-4)', borderBottom: '1px solid var(--glass-border)',
      }}>
        <span style={{ color: 'var(--color-primary)', opacity: 0.7, display: 'flex' }}>{icon}</span>
        <span style={{
          fontSize: 'var(--text-2xs)', fontWeight: 900,
          letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--text-tertiary)',
        }}>{title}</span>
      </div>
      <div style={{ padding: '0 var(--sp-4) var(--sp-2)' }}>{kids}</div>
    </div>
  );
}

async function compressToMax(canvas: HTMLCanvasElement, maxKB = 200): Promise<Blob> {
  const maxBytes = maxKB * 1024;
  let quality = 0.85, blob: Blob | null = null;
  while (quality >= 0.20) {
    blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/webp', quality));
    if (!blob || blob.size <= maxBytes) break;
    quality -= 0.08;
  }
  return blob ?? (await new Promise(res => canvas.toBlob(res, 'image/webp', 0.20)) as Blob);
}

async function cropAndCompress(
  src: string, cropX: number, cropY: number, cropSize: number,
): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.src = src;
    img.onerror = () => reject(new Error('فشل تحميل الصورة'));
    img.onload = async () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 600; canvas.height = 600;
        canvas.getContext('2d')!.drawImage(img, cropX, cropY, cropSize, cropSize, 0, 0, 600, 600);
        const blob = await compressToMax(canvas, 200);
        resolve(new File([blob], 'avatar.webp', { type: 'image/webp' }));
      } catch (e) { reject(e); }
    };
  });
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = () => reject(new Error('فشل قراءة الملف'));
    reader.readAsDataURL(file);
  });
}

export default function ProfilePage() {
  const router = useRouter();

  const [profile,    setProfile]    = useState<any>(null);
  const [loading,    setLoading]    = useState(true);
  const [uploading,  setUploading]  = useState(false);
  const [validating, setValidating] = useState(false);
  const [cropSrc,    setCropSrc]    = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push('/login'); return; }
      const { data } = await supabase.rpc('get_my_profile');
      setProfile(data);
      setLoading(false);
    };
    load();
  }, [router]);

  const uploadAvatar = async (file: File) => {
    if (!profile?.id) return;
    setUploading(true);
    try {
      const path = `${profile.id}_avatar.webp`;
      const { error } = await supabase.storage
        .from('Avatars').upload(path, file, { upsert: true, cacheControl: '3600' });
      if (error) throw error;

      const url = supabase.storage.from('Avatars').getPublicUrl(path).data.publicUrl;
      await supabase.from('profiles').update({ avatar_url: url }).eq('id', profile.id);
      setProfile((p: any) => ({ ...p, avatar_url: url }));
      toast.success('تم تحديث صورتك ✅');
    } catch (e: any) {
      toast.error('فشل رفع الصورة، حاول مجدداً');
    } finally {
      setUploading(false);
    }
  };

  const handleCropConfirm = async (cropX: number, cropY: number, cropSize: number) => {
    setValidating(true);
    try {
      const file   = await cropAndCompress(cropSrc, cropX, cropY, cropSize);
      const base64 = await fileToBase64(file);
      const check  = await moderateImage(profile?.id ?? 'anonymous', base64, 'image/webp');

      if (!check.valid) {
        toast.error(check.reason || 'الصورة لا تلبي معايير المنصة');
        URL.revokeObjectURL(cropSrc);
        setCropSrc('');
        return;
      }

      URL.revokeObjectURL(cropSrc);
      setCropSrc('');
      await uploadAvatar(file);
    } catch (e: any) {
      toast.error(e?.message || 'حدث خطأ في معالجة الصورة');
      URL.revokeObjectURL(cropSrc);
      setCropSrc('');
    } finally {
      setValidating(false);
    }
  };

  const handleCropCancel = () => {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc('');
  };

  // ✅ logout موحد — يُلغي FCM tokens أولاً
  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      router.push('/');
    } catch (_) {
      router.push('/');
    }
  };

  if (loading || !profile) return (
    <div style={{ height: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
        style={{ width: 32, height: 32, borderRadius: '50%', border: '2.5px solid var(--color-primary)', borderTopColor: 'transparent' }}
      />
    </div>
  );

  const p         = profile;
  const isMale    = p.gender === 'male';
  const gender    = isMale ? 'male' : 'female';
  const committed = COMMITTED_LEVELS.includes(p.religious_commitment ?? -1);
  const status    = getOnlineStatus(p.last_active_at, p.gender);
  const pct       = p.profile_completion_percent ?? 0;
  const pctColor  = pct >= 80 ? '#22c55e' : pct >= 50 ? 'var(--color-gold)' : 'var(--color-accent)';
  const loc       = [p.country, p.city].filter(Boolean).join(' — ');
  const hw        = [
    p.height ? `${p.height} سم` : null,
    p.weight ? `${p.weight} كغ` : null,
  ].filter(Boolean).join(' · ') || null;

  return (
    <div dir="rtl" style={{ padding: '0 var(--sp-4) var(--sp-8)', maxWidth: 600, margin: '0 auto' }}>

      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        gap: 'var(--sp-3)', padding: 'var(--sp-6) 0 var(--sp-4)',
      }}>
        <div style={{ position: 'relative' }}>
          <img
            src={p.avatar_url || '/default-avatar.png'}
            alt={p.full_name}
            style={{
              width: 'var(--avatar-xl)', height: 'var(--avatar-xl)',
              borderRadius: '50%', objectFit: 'cover',
              border: '3px solid var(--color-primary)',
              filter: p.is_photos_blurred ? 'blur(12px)' : 'none',
            }}
          />
          {status.color === '#22c55e' && (
            <div style={{
              position: 'absolute', bottom: 4, left: 4,
              width: 14, height: 14, borderRadius: '50%',
              background: '#22c55e', border: '2px solid var(--bg-main)',
            }} />
          )}
          <label style={{ position: 'absolute', bottom: 0, right: 0, cursor: 'pointer' }}>
            <input
              type="file" accept="image/*" style={{ display: 'none' }}
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) setCropSrc(URL.createObjectURL(f));
                e.target.value = '';
              }}
            />
            <motion.div
              whileTap={{ scale: 0.88 }}
              style={{
                width: 32, height: 32, borderRadius: '50%',
                background: 'var(--color-primary)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                border: '2px solid var(--bg-main)',
                boxShadow: '0 2px 8px var(--shadow-red-glow)',
              }}
            >
              {uploading
                ? <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }}
                    style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff' }}
                  />
                : <Camera size={14} color="#fff" />}
            </motion.div>
          </label>
        </div>

        <span style={{ color: 'var(--text-main)', fontWeight: 900, fontSize: 'var(--text-2xl)', textAlign: 'center' }}>
          {p.full_name}
        </span>

        <div style={{
          display: 'flex', alignItems: 'center',
          gap: 'var(--sp-4)', flexWrap: 'wrap', justifyContent: 'center',
        }}>
          {p.age && (
            <span style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
              {p.age} سنة
            </span>
          )}
          {p.city && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-1)', color: 'var(--text-tertiary)', fontSize: 'var(--text-xs)' }}>
              <MapPin size={12} />{p.city}
            </span>
          )}
          <motion.button
            whileTap={{ scale: 0.85 }}
            onClick={() => router.push('/profile/edit')}
            style={{
              display: 'flex', alignItems: 'center', gap: 'var(--sp-1)',
              padding: 'var(--sp-1) var(--sp-3)',
              borderRadius: 'var(--radius-full)',
              background: 'var(--color-primary-xsoft)',
              border: '1px solid var(--color-primary-soft)',
              cursor: 'pointer', color: 'var(--color-primary)',
            }}
          >
            <Edit3 size={12} />
            <span style={{ fontSize: 'var(--text-2xs)', fontWeight: 700 }}>تعديل</span>
          </motion.button>
        </div>

        <span style={{ fontSize: 'var(--text-xs)', color: status.color, fontWeight: 500 }}>
          {status.text}
        </span>
      </div>

      {pct > 0 && (
        <div style={{
          marginBottom: 'var(--sp-3)', borderRadius: 'var(--radius-md)',
          padding: 'var(--sp-4)', background: 'var(--glass-bg)',
          border: `1px solid ${pct >= 80 ? 'rgba(34,197,94,0.3)' : 'var(--glass-border)'}`,
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-2)' }}>
            <span style={{ color: 'var(--text-tertiary)', fontSize: 'var(--text-xs)' }}>اكتمال الملف</span>
            <span style={{ color: pctColor, fontWeight: 900, fontSize: 'var(--text-md)' }}>{pct}%</span>
          </div>
          <div style={{ height: 6, borderRadius: 99, background: 'var(--glass-border)', overflow: 'hidden' }}>
            <motion.div
              initial={{ width: 0 }} animate={{ width: `${pct}%` }}
              transition={{ duration: 1.2, ease: [0.34, 1.56, 0.64, 1] }}
              style={{ height: '100%', borderRadius: 99, background: pctColor }}
            />
          </div>
        </div>
      )}

      <Block title="البيانات الأساسية" icon={<Users size={13}/>}>
        <Row icon={<Users size={13}/>}      label="الحالة المدنية" value={p.marital_status ? getMaritalLabel(p.marital_status, gender) : null} />
        <Row icon={<Globe size={13}/>}      label="الجنسية"        value={p.nationality} />
        <Row icon={<MapPin size={13}/>}     label="الإقامة"        value={loc} />
        <Row icon={<Ruler size={13}/>}      label="الطول / الوزن"  value={hw} />
        <Row icon={<Smile size={13}/>}      label="لون البشرة"     value={p.skin_color} />
        <Row icon={<Globe size={13}/>}      label="الانتقال"       value={p.travel_willingness} />
        <Row icon={<HandHeart size={13}/>}  label="جاهزية الزواج"  value={p.readiness_level === READINESS_LEVEL_NOW ? '🟢 جاهز حالاً' : null} />
      </Block>

      <Block title="المهنة والتعليم" icon={<Briefcase size={13}/>}>
        <Row icon={<Briefcase size={13}/>}     label="المهنة"          value={p.occupation_id ? getSpecialtyLabel(p.occupation_id, gender) : null} />
        <Row icon={<GraduationCap size={13}/>} label="المستوى الدراسي" value={p.education_level ? getEducationLabel(p.education_level) : null} />
        <Row icon={<Star size={13}/>}          label="الوضع المادي"    value={p.financial_status} />
      </Block>

      <Block title="السكن" icon={<Home size={13}/>}>
        <Row icon={<Home size={13}/>} label="السكن الحالي" value={p.housing_type ? getHousingLabel(p.housing_type) : null} />
        <Row icon={<Home size={13}/>} label="بعد الزواج"   value={p.preferred_housing} />
      </Block>

      <Block title="الدين والالتزام" icon={<Moon size={13}/>}>
        <Row icon={<Moon size={13}/>}     label="الالتزام"     value={p.religious_commitment ? getReligiousLabel(p.religious_commitment, gender) : null} />
        <Row icon={<BookOpen size={13}/>} label="حفظ القرآن"   value={p.quran_memorization} />
        {isMale && committed && <>
          <Row icon={<Flame size={13}/>}    label="اللحية"       value={p.beard_style} />
          <Row icon={<Activity size={13}/>} label="صلاة الجماعة" value={p.prayer_commitment} />
        </>}
        {!isMale && committed && (
          <Row icon={<ShieldCheck size={13}/>} label="اللباس" value={p.hijab_style} />
        )}
      </Block>

      <Block title="الأطفال" icon={<Baby size={13}/>}>
        <Row icon={<Baby size={13}/>}  label="لديه أطفال"    value={p.children_count > 0 ? `نعم (${p.children_count})` : 'لا'} />
        {p.children_count > 0 && (
          <Row icon={<Users size={13}/>} label="الحضانة" value={p.children_custody} />
        )}
        <Row icon={<Baby size={13}/>}  label="رغبة بالإنجاب" value={p.desire_for_children} />
      </Block>

      <Block title="الصحة والعادات" icon={<Activity size={13}/>}>
        <Row icon={<Activity size={13}/>} label="الحالة الصحية" value={p.health_status} />
        {isMale && <Row icon={<Flame size={13}/>} label="التدخين" value={p.smoking} />}
      </Block>

      {!isMale && (
        <Block title="الزواج" icon={<HandHeart size={13}/>}>
          <Row icon={<HandHeart size={13}/>} label="قبول التعدد"      value={p.polygamy_acceptance} />
          <Row icon={<Briefcase size={13}/>} label="العمل بعد الزواج" value={p.work_after_marriage} />
        </Block>
      )}

      <Block title="الطبع والشخصية" icon={<Smile size={13}/>}>
        <Row icon={<Smile size={13}/>}     label="الشخصية"         value={p.social_type} />
        <Row icon={<Moon size={13}/>}      label="صباحي / مسائي"   value={p.morning_evening} />
        <Row icon={<Home size={13}/>}      label="وقت المنزل"      value={p.home_time} />
        <Row icon={<Users size={13}/>}     label="أسلوب الحوار"    value={p.conflict_style} />
        <Row icon={<HandHeart size={13}/>} label="التعبير العاطفي" value={p.affection_style} />
        <Row icon={<Star size={13}/>}      label="أولويات الحياة"  value={p.life_priority} />
        <Row icon={<Baby size={13}/>}      label="أسلوب التربية"   value={p.parenting_style} />
        <Row icon={<Home size={13}/>}      label="العلاقة بالأسرة" value={p.relationship_with_family} />
      </Block>

      {!!p.bio && (
        <div style={{
          marginBottom: 'var(--sp-3)', borderRadius: 'var(--radius-md)',
          background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', padding: 'var(--sp-4)',
        }}>
          <p style={{ color: 'var(--text-tertiary)', fontSize: 'var(--text-2xs)', fontWeight: 900, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 'var(--sp-2)' }}>
            نبذة شخصية
          </p>
          <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)', lineHeight: 'var(--lh-relaxed)', margin: 0 }}>
            {p.bio}
          </p>
        </div>
      )}

      {!!p.partner_requirements && (
        <div style={{
          marginBottom: 'var(--sp-3)', borderRadius: 'var(--radius-md)',
          background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', padding: 'var(--sp-4)',
        }}>
          <p style={{ color: 'var(--text-tertiary)', fontSize: 'var(--text-2xs)', fontWeight: 900, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 'var(--sp-2)' }}>
            يبحث عن
          </p>
          <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)', lineHeight: 'var(--lh-relaxed)', margin: 0 }}>
            {p.partner_requirements}
          </p>
        </div>
      )}

      {/* ✅ logout يُلغي FCM tokens أولاً */}
      <motion.button
        whileTap={{ scale: 0.97 }}
        onClick={handleLogout}
        disabled={loggingOut}
        style={{
          width: '100%', padding: 'var(--sp-4)',
          borderRadius: 'var(--radius-lg)', marginTop: 'var(--sp-4)',
          background: 'rgba(248,113,113,0.08)',
          border: '1px solid rgba(248,113,113,0.2)',
          color: '#f87171', fontWeight: 700, fontSize: 'var(--text-sm)',
          cursor: loggingOut ? 'not-allowed' : 'pointer',
          fontFamily: 'inherit', opacity: loggingOut ? 0.6 : 1,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--sp-2)',
        }}
      >
        {loggingOut
          ? <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }}
              style={{ width: 16, height: 16, borderRadius: '50%', border: '2px solid rgba(248,113,113,0.3)', borderTopColor: '#f87171' }} />
          : <><LogOut size={16} /> تسجيل الخروج</>
        }
      </motion.button>

      {cropSrc && (
        <CropModal
          src={cropSrc}
          onConfirm={handleCropConfirm}
          onCancel={handleCropCancel}
          validating={validating}
        />
      )}
    </div>
  );
}