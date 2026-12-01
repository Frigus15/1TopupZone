export default function BrandMark({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block' }}
    >
      <path
        d="M12 2.5L20.5 8.5L12 21.5L3.5 8.5L12 2.5Z"
        fill="var(--hot-pink)"
        fillOpacity="0.16"
        stroke="var(--hot-pink)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 8.5H20.5M12 2.5V21.5"
        stroke="var(--forest-green)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
