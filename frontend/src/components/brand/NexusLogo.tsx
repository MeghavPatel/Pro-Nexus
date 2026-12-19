import React from 'react';

interface NexusLogoProps {
  size?: number;
  variant?: 'obsidian' | 'crystal';
  className?: string;
}

export const NexusLogo: React.FC<NexusLogoProps> = ({
  size = 22,
  variant = 'obsidian',
  className = '',
}) => {
  if (variant === 'crystal') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
      >
        <defs>
          <radialGradient id="nexusCrystal" cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="42%" stopColor="#38BDF8" />
            <stop offset="78%" stopColor="#0071A4" />
            <stop offset="100%" stopColor="#0F172A" />
          </radialGradient>
        </defs>
        <circle cx="20" cy="20" r="18.5" fill="url(#nexusCrystal)" stroke="rgba(255,255,255,0.85)" strokeWidth="1.5" />
        <path
          d="M11 11.5C14.5 7.8 22 6.8 27.5 9.2"
          stroke="rgba(255,255,255,0.7)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M13.5 26.5V13.5L26.5 26.5V13.5"
          stroke="#FFFFFF"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <path
        d="M18 3L30.99 10.5V25.5L18 33L5.01 25.5V10.5L18 3Z"
        fill="#141518"
      />
      <path
        d="M12.5 23.2V12.8L23.5 23.2V12.8"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
