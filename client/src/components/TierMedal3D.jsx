const TROPHY_DEPTH_LAYERS = [-2.5, 0, 2.5];

const TIER_METALS = {
  'tier-customer': {
    bright: '#ffd1a8',
    mid: '#cd7b49',
    dark: '#6e3214',
    deep: '#3f1907',
    plaque: 'BRONZE',
  },
  'tier-reseller': {
    bright: '#ffffff',
    mid: '#aebfd6',
    dark: '#4d5d73',
    deep: '#232c3b',
    plaque: 'SILVER',
  },
  'tier-vip': {
    bright: '#fff4ba',
    mid: '#dfb038',
    dark: '#88600c',
    deep: '#452e03',
    plaque: 'VIP GOLD',
  },
  'tier-admin': {
    bright: '#fff4ba',
    mid: '#dfb038',
    dark: '#88600c',
    deep: '#452e03',
    plaque: 'EXECUTIVE',
  },
};

function TrophySculptSvg({ tierClass, idSuffix, sideView = false }) {
  const palette = TIER_METALS[tierClass] || TIER_METALS['tier-customer'];
  const bodyGradId = `trophy-body-${tierClass}-${idSuffix}`;
  const rimGradId = `trophy-rim-${tierClass}-${idSuffix}`;
  const darkGradId = `trophy-dark-${tierClass}-${idSuffix}`;

  return (
    <svg className="trophy3d-svg" viewBox="0 0 88 78" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={bodyGradId} x1="18" y1="6" x2="70" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bright} />
          <stop offset="42%" stopColor={palette.mid} />
          <stop offset="82%" stopColor={palette.dark} />
          <stop offset="100%" stopColor={palette.deep} />
        </linearGradient>
        <linearGradient id={rimGradId} x1="20" y1="8" x2="68" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bright} />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0.92" />
          <stop offset="100%" stopColor={palette.mid} />
        </linearGradient>
        <linearGradient id={darkGradId} x1="44" y1="8" x2="44" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.dark} />
          <stop offset="100%" stopColor={palette.deep} />
        </linearGradient>
      </defs>

      {/* Top Crown Finial for VIP / Admin / Reseller */}
      {(tierClass === 'tier-vip' || tierClass === 'tier-admin') && (
        <path
          d="M36 9L39 3L44 7L49 3L52 9H36Z"
          fill={`url(#${rimGradId})`}
          stroke={palette.deep}
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
      )}

      {/* Left & Right Sculpted Wing Handles */}
      {!sideView && (
        <>
          <path
            d="M24 15C13 15 8 22 10 31C12 39 20 42 27 42"
            stroke={`url(#${bodyGradId})`}
            strokeWidth="4.4"
            strokeLinecap="round"
          />
          <path
            d="M24 15C14 15 10 22 11.8 30C13.5 36.5 20 39.8 26 40.2"
            stroke={palette.bright}
            strokeOpacity="0.55"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <path
            d="M64 15C75 15 80 22 78 31C76 39 68 42 61 42"
            stroke={`url(#${bodyGradId})`}
            strokeWidth="4.4"
            strokeLinecap="round"
          />
          <path
            d="M64 15C74 15 78 22 76.2 30C74.5 36.5 68 39.8 62 40.2"
            stroke={palette.bright}
            strokeOpacity="0.55"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </>
      )}

      {/* Chalice Cup Bowl */}
      <path
        d={
          sideView
            ? 'M29 12H59L55 37C54 47 49 52 44 53C39 52 34 47 33 37L29 12Z'
            : 'M21 12H67L62.5 36C60.5 47 52.5 53 44 53C35.5 53 27.5 47 25.5 36L21 12Z'
        }
        fill={`url(#${bodyGradId})`}
        stroke={palette.deep}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Cup Lip / Beveled Rim */}
      <rect
        x={sideView ? '27' : '19'}
        y="9"
        width={sideView ? '34' : '50'}
        height="5.5"
        rx="2.75"
        fill={`url(#${rimGradId})`}
        stroke={palette.deep}
        strokeWidth="1"
      />

      {/* Fluted Neck Collar & Stem */}
      <ellipse cx="44" cy="54.5" rx="9" ry="2.8" fill={`url(#${rimGradId})`} stroke={palette.deep} strokeWidth="0.9" />
      <path
        d="M39.5 56H48.5L51 69H37L39.5 56Z"
        fill={`url(#${bodyGradId})`}
        stroke={palette.deep}
        strokeWidth="1.1"
      />
      {/* Stem Mid Knop Ring */}
      <rect x="36.5" y="60.5" width="15" height="3.6" rx="1.8" fill={`url(#${rimGradId})`} stroke={palette.deep} strokeWidth="0.8" />
      {/* Base Foot Flange */}
      <path
        d="M29 73C29 69.5 34.5 68 44 68C53.5 68 59 69.5 59 73V76H29V73Z"
        fill={`url(#${darkGradId})`}
        stroke={palette.bright}
        strokeOpacity="0.4"
        strokeWidth="0.9"
      />
    </svg>
  );
}

function ReverseCrestSvg({ tierClass }) {
  if (tierClass === 'tier-vip' || tierClass === 'tier-admin') {
    return (
      <svg className="trophy3d-back-crest" viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path
          d="M11 21L15 11L24 17L33 11L37 21H11Z"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M15 26L24 38L33 26L29 22H19L15 26Z"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (tierClass === 'tier-reseller') {
    return (
      <svg className="trophy3d-back-crest" viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <polygon
          points="24,6 39,15 39,33 24,42 9,33 9,15"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <polygon
          points="24,14 32,24 24,34 16,24"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg className="trophy3d-back-crest" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path
        d="M24 7L38 12.5V23.5C38 32.5 31.8 39 24 41.5C16.2 39 10 32.5 10 23.5V12.5L24 7Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <polygon
        points="24,16 26.7,21.5 32.8,22.4 28.4,26.6 29.5,32.7 24,29.8 18.5,32.7 19.6,26.6 15.2,22.4 21.3,21.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function TierMedal3D({
  tierClass = 'tier-customer',
  medalImg,
  medalLabel,
  tierName = 'Bronze Tier',
  roleCode = 'BRONZE',
}) {
  const palette = TIER_METALS[tierClass] || TIER_METALS['tier-customer'];
  const plaqueText = roleCode || palette.plaque;

  return (
    <div className={`trophy3d-showcase ${tierClass}`} title={medalLabel || tierName}>
      <div className="trophy3d-aura" aria-hidden="true" />
      <div className="trophy3d-stage">
        <div className="trophy3d-rotor">
          {/* Upper Sculpted 3D Cup, Wing Handles & Stem */}
          <div className="trophy3d-cup-assembly">
            {TROPHY_DEPTH_LAYERS.map((z, idx) => (
              <div
                key={z}
                className={`trophy3d-plane ${idx === 1 ? 'mid' : ''}`}
                style={{ transform: `translateZ(${z}px)` }}
              >
                <TrophySculptSvg tierClass={tierClass} idSuffix={`z${idx}`} />
              </div>
            ))}

            {/* Orthogonal Y-axis rib so side profile stays full and 3D */}
            <div className="trophy3d-plane trophy3d-plane-cross" style={{ transform: 'rotateY(90deg)' }}>
              <TrophySculptSvg tierClass={tierClass} idSuffix="cross" sideView />
            </div>

            {/* Front Mounted Tier Emblem Crest on the Trophy Cup */}
            <div className="trophy3d-crest trophy3d-crest-front">
              <div className="trophy3d-crest-ring" aria-hidden="true" />
              <div className="trophy3d-crest-well">
                <img
                  src={medalImg}
                  alt={medalLabel || tierName}
                  className="trophy3d-crest-img"
                  loading="eager"
                />
              </div>
              <div className="trophy3d-specular" aria-hidden="true" />
            </div>

            {/* Reverse Trophy Crest Hallmark */}
            <div className="trophy3d-crest trophy3d-crest-back" aria-hidden="true">
              <div className="trophy3d-crest-ring" />
              <div className="trophy3d-back-core">
                <span className="trophy3d-back-brand">1TZ</span>
                <ReverseCrestSvg tierClass={tierClass} />
              </div>
              <div className="trophy3d-specular" />
            </div>
          </div>

          {/* Solid 3D Rectangular Obsidian & Metal Pedestal Plinth */}
          <div className="trophy3d-plinth" aria-hidden="true">
            <div className="trophy3d-plinth-face plinth-top" />
            <div className="trophy3d-plinth-face plinth-front">
              <span className="trophy3d-plaque">{plaqueText}</span>
            </div>
            <div className="trophy3d-plinth-face plinth-back">
              <span className="trophy3d-plaque">1TOPUPZONE</span>
            </div>
            <div className="trophy3d-plinth-face plinth-left" />
            <div className="trophy3d-plinth-face plinth-right" />
          </div>
        </div>
      </div>
      <div className="trophy3d-floor-shadow" aria-hidden="true" />
    </div>
  );
}
