import type { Request } from 'express';

/**
 * Returns full accessible URL for an image stored relative to backend uploads directory
 */
export const getFullImageUrl = (req: Request, imagePath?: string | null): string | null => {
  if (!imagePath) return null;
  if (imagePath.startsWith('http://') || imagePath.startsWith('https://')) {
    return imagePath;
  }
  const protocol = req.protocol || 'http';
  const host = req.get('host') || 'localhost:3001';
  const cleanPath = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  return `${protocol}://${host}${cleanPath}`;
};
