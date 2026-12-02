import React, { useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { AvatarMedia } from './AvatarMedia';
import { isRealMediaUrl } from '../../utils/profileHelpers';

interface ImageFileFieldProps {
  label: string;
  helperText?: string;
  value?: string | null;
  onChange: (nextUrl: string) => void;
  name?: string;
  variant?: 'avatar' | 'logo' | 'cover';
  maxDimension?: number;
  darkSurface?: boolean;
}

async function resizeImageFileToDataUrl(file: File, maxDimension: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (!rawDataUrl) {
        reject(new Error('Fichier image vide.'));
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          const longestSide = Math.max(img.width, img.height);
          if (!longestSide || longestSide <= maxDimension) {
            resolve(rawDataUrl);
            return;
          }
          const scale = maxDimension / longestSide;
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          resolve(canvas.toDataURL(mime, 0.85));
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const ImageFileField: React.FC<ImageFileFieldProps> = ({
  label,
  helperText,
  value,
  onChange,
  name,
  variant = 'avatar',
  maxDimension = 640,
  darkSurface = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const hasImage = isRealMediaUrl(value);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('Veuillez sélectionner un fichier image (JPG, PNG, WebP).');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setError('Image trop volumineuse (maximum 6 Mo).');
      return;
    }

    setProcessing(true);
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, maxDimension);
      onChange(dataUrl);
    } catch (err: any) {
      setError(err?.message || 'Erreur lors du chargement de l’image.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className={`block text-xs font-bold ${darkSurface ? 'text-slate-200' : 'text-slate-800'}`}>
          {label}
        </label>
        {hasImage && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-xs font-semibold text-rose-600 hover:text-rose-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Supprimer</span>
          </button>
        )}
      </div>

      {variant === 'cover' ? (
        <div
          className={`rounded-xl border border-dashed overflow-hidden ${
            darkSurface ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-slate-50'
          }`}
        >
          {hasImage ? (
            <div className="relative aspect-[16/5] w-full bg-slate-100">
              <img
                src={String(value)}
                alt={label}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="py-6 px-4 text-center text-xs text-slate-500">
              Aucune image de couverture définie
            </div>
          )}
          <div className="p-3 flex items-center justify-between gap-3 border-t border-slate-200/70 bg-white">
            <span className="text-xs text-slate-500">
              {helperText || 'Format paysage recommandé (JPG ou PNG).'}
            </span>
            <button
              type="button"
              disabled={processing}
              onClick={() => inputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{processing ? 'Chargement...' : hasImage ? 'Changer' : 'Importer'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 rounded-xl border ${
            darkSurface ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <AvatarMedia
            src={hasImage ? value : ''}
            name={name}
            alt={label}
            shape={variant === 'logo' ? 'rounded' : 'circle'}
            className="w-16 h-16 border border-slate-200"
            textClassName="text-base font-bold"
          />
          <div className="flex-1 min-w-0 space-y-2">
            {helperText && (
              <p className={`text-xs ${darkSurface ? 'text-slate-400' : 'text-slate-500'}`}>
                {helperText}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={processing}
                onClick={() => inputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#0B3EA8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {processing ? 'Traitement...' : hasImage ? 'Remplacer la photo' : 'Choisir une image'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />

      {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
    </div>
  );
};
