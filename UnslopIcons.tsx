import React from 'react';

export interface UnslopIconProps {
  name: string;
  size?: number;
  color?: string;
  className?: string;
}

/**
 * Clean Monoline & Duotone Enterprise Medical Vector SVG Icon Suite (UnslopIcons)
 * Zero emojis — sharp vector icons matching DAWAYA palette (#0D1F38, #138866, #0097A7, #CFD29D).
 */
export function UnslopIcon({
  name,
  size = 18,
  color = 'currentColor',
  className = '',
}: UnslopIconProps) {
  const n = (name || '').toLowerCase();

  switch (n) {
    case 'shield':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        </svg>
      );
    case 'user':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
          <circle cx="12"cy="7"r="4"/>
        </svg>
      );
    case 'check':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2.4"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
      );
    case 'trash':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <polyline points="3 6 5 6 21 6"/>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        </svg>
      );
    case 'eye':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
          <circle cx="12"cy="12"r="3"/>
        </svg>
      );
    case 'pill':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/>
          <path d="m8.5 8.5 7 7"/>
        </svg>
      );
    case 'hospital':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <rect x="3"y="3"width="18"height="18"rx="3"/>
          <path d="M12 8v8M8 12h8"/>
        </svg>
      );
    case 'building':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <rect width="16"height="20"x="4"y="2"rx="2"/>
          <path d="M9 22v-4h6v4"/>
          <path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>
        </svg>
      );
    case 'cart':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <circle cx="8"cy="21"r="1"/>
          <circle cx="19"cy="21"r="1"/>
          <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>
        </svg>
      );
    case 'truck':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
          <path d="M15 18H9"/>
          <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
          <circle cx="17"cy="18"r="2"/>
          <circle cx="7"cy="18"r="2"/>
        </svg>
      );
    case 'map_pin':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>
          <circle cx="12"cy="10"r="3"/>
        </svg>
      );
    case 'phone':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>
        </svg>
      );
    case 'lock':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <rect width="18"height="11"x="3"y="11"rx="2"/>
          <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
        </svg>
      );
    case 'settings':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <circle cx="12"cy="12"r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      );
    case 'search':
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2.2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <circle cx="11"cy="11"r="8"/>
          <path d="m21 21-4.3-4.3"/>
        </svg>
      );
    default:
      return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24"fill="none"stroke={color} strokeWidth="2"strokeLinecap="round"strokeLinejoin="round"aria-hidden="true">
          <circle cx="12"cy="12"r="9"/>
          <path d="M12 8v4l3 3"/>
        </svg>
      );
  }
}

export default UnslopIcon;
