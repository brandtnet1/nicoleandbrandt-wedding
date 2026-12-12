// The event date is kept as a historical keepsake, not as a countdown.
export const wedding = {
  couple: 'Nicole & Brandt',
  date: 'November 28, 2026',
  city: 'Woodstock, Georgia',
  venue: "Rocky's Lake Estate",
} as const;

export type RecapPhoto = { src: string; alt: string; caption: string; position?: string };

// Add only approved, web-sized files and meaningful alt text.
// Keep the existing story collection separate from wedding-day photography.
export const weddingDayPhotos: readonly RecapPhoto[] = [];
