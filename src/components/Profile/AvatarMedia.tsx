import React, { useState, useEffect } from 'react';
import { getInitials, isRealMediaUrl } from '../../utils/profileHelpers';

interface AvatarMediaProps {
  src?: string | null;
  name?: string | null;
  alt?: string;
  className?: string;
  textClassName?: string;
  shape?: 'circle' | 'rounded' | 'square';
}

export const AvatarMedia: React.FC<AvatarMediaProps> = ({
  src,
  name,
  alt,
  className = 'w-12 h-12',
  textClassName = 'text-sm font-bold',
  shape = 'circle',
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const shapeClass =
    shape === 'circle' ? 'rounded-full' : shape === 'rounded' ? 'rounded-xl' : 'rounded-lg';

  const cleanSrc = isRealMediaUrl(src) ? String(src).trim() : '';

  if (cleanSrc && !hasError) {
    return (
      <img
        src={cleanSrc}
        alt={alt || name || 'Photo de profil'}
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        className={`${className} ${shapeClass} object-cover bg-slate-100 shrink-0`}
      />
    );
  }

  return (
    <div
      aria-label={alt || name || 'Initiales'}
      className={`${className} ${shapeClass} bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0 select-none ${textClassName}`}
    >
      {getInitials(name)}
    </div>
  );
};
