import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { getLmsMediaDataUrl } from '../services/schoolService';
import { resolveQuestionImageUrl } from '../utils/lmsQuestionExcel';
import {
  getCachedLmsMediaSync,
  isLmsMediaRef,
  resolveLmsMediaWithCache,
} from '../utils/lmsQuestionMedia';

interface LmsQuestionImageProps {
  imageUrl?: string;
  alt: string;
  className?: string;
  onClick?: () => void;
  title?: string;
}

export const LmsQuestionImage: React.FC<LmsQuestionImageProps> = ({
  imageUrl,
  alt,
  className = '',
  onClick,
  title,
}) => {
  const trimmed = (imageUrl || '').trim();
  const needsAsyncMedia = isLmsMediaRef(trimmed);

  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    if (!trimmed) return '';
    if (needsAsyncMedia) {
      return getCachedLmsMediaSync(trimmed) || '';
    }
    return resolveQuestionImageUrl(trimmed);
  });
  const [loading, setLoading] = useState<boolean>(() => {
    return Boolean(needsAsyncMedia && !getCachedLmsMediaSync(trimmed));
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);

    if (!trimmed) {
      setResolvedSrc('');
      setLoading(false);
      return;
    }

    if (!isLmsMediaRef(trimmed)) {
      setResolvedSrc(resolveQuestionImageUrl(trimmed));
      setLoading(false);
      return;
    }

    const syncHit = getCachedLmsMediaSync(trimmed);
    if (syncHit) {
      setResolvedSrc(syncHit);
      setLoading(false);
      return;
    }

    setLoading(true);
    resolveLmsMediaWithCache(trimmed, getLmsMediaDataUrl)
      .then((dataUrl) => {
        if (!active) return;
        if (dataUrl) {
          setResolvedSrc(dataUrl);
          setFailed(false);
        } else {
          setResolvedSrc('');
          setFailed(true);
        }
      })
      .catch(() => {
        if (!active) return;
        setResolvedSrc('');
        setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [trimmed]);

  if (!trimmed) return null;

  if (loading) {
    return (
      <div className="inline-flex items-center gap-2 px-3 py-4 rounded-lg border border-[#DDD9CE] bg-[#F8F6F0] text-xs text-[#5C6660] animate-pulse">
        <ImageIcon className="w-4 h-4 text-[#064E3B]" />
        <span>Memuat gambar soal...</span>
      </div>
    );
  }

  if (failed || !resolvedSrc) {
    return (
      <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-[11px] text-amber-800">
        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
        <span>Gambar soal tidak dapat dimuat.</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      title={title}
      referrerPolicy="no-referrer"
      onClick={onClick}
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
