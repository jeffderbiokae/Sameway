// Shared colours and spacing, so every screen looks the same.
// Colours chosen for strong contrast on cheap, dim phone screens in sunlight.
export const colors = {
  background: '#FFFFFF',
  text: '#1A1A1A',
  mutedText: '#555555',
  primary: '#0B6E4F',
  primaryText: '#FFFFFF',
  // Dark red: readable on white (contrast above 7:1).
  error: '#A61B1B',
  border: '#767676',
  disabled: '#9A9A9A',
} as const;

export const spacing = {
  small: 8,
  medium: 16,
  large: 24,
} as const;

export const fontSizes = {
  body: 16,
  large: 20,
  heading: 24,
  title: 32,
} as const;

// Buttons and fields at least 48 points tall are easy to press with a thumb.
export const touchTarget = 48;
