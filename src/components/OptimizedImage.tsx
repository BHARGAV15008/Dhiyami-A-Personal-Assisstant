import type { ImgHTMLAttributes } from 'react';

interface OptimizedImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  /** Optional WebP variant URL served via <picture> source when available. */
  webpSrc?: string;
}

/**
 * Lazy-loaded, async-decoded image helper with optional WebP <source> negotiation
 * and explicit dimensions to prevent layout shift.
 */
export function OptimizedImage({
  webpSrc,
  src,
  alt,
  loading = 'lazy',
  decoding = 'async',
  className,
  ...rest
}: OptimizedImageProps) {
  if (webpSrc) {
    return (
      <picture>
        <source srcSet={webpSrc} type="image/webp" />
        <img
          src={src}
          alt={alt}
          loading={loading}
          decoding={decoding}
          className={className}
          {...rest}
        />
      </picture>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding={decoding}
      className={className}
      {...rest}
    />
  );
}
