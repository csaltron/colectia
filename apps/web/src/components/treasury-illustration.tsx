/** Ilustración editorial del registro: panel de tesorería con cuotas, gráfico y comprobante. Solo usa colores del sistema Índigo Escolar. */
export function TreasuryIllustration() {
  return (
    <svg viewBox="0 0 560 420" role="img" aria-label="Panel de tesorería de un curso con cuotas al día, gastos con comprobante y saldo" className="w-full h-auto">
      <rect width="560" height="420" className="fill-surface-container-low" />
      <circle cx="470" cy="70" r="120" className="fill-primary-container" opacity="0.6" />
      <circle cx="80" cy="380" r="90" className="fill-secondary-container" opacity="0.7" />

      {/* Ventana principal */}
      <g transform="translate(60 60)">
        <rect width="380" height="270" rx="16" className="fill-surface-container-lowest stroke-outline-variant" strokeWidth="1.5" />
        <rect width="380" height="40" rx="16" className="fill-primary" />
        <rect y="24" width="380" height="16" className="fill-primary" />
        <circle cx="22" cy="20" r="5" className="fill-on-primary" opacity="0.6" />
        <circle cx="38" cy="20" r="5" className="fill-on-primary" opacity="0.6" />
        <circle cx="54" cy="20" r="5" className="fill-on-primary" opacity="0.6" />

        {/* Indicadores */}
        <g transform="translate(20 58)">
          <rect width="104" height="56" rx="10" className="fill-surface-container-low" />
          <rect x="12" y="12" width="48" height="8" rx="4" className="fill-outline-variant" />
          <rect x="12" y="30" width="72" height="14" rx="5" className="fill-primary" />
          <rect x="118" width="104" height="56" rx="10" className="fill-surface-container-low" />
          <rect x="130" y="12" width="40" height="8" rx="4" className="fill-outline-variant" />
          <rect x="130" y="30" width="64" height="14" rx="5" className="fill-secondary" />
          <rect x="236" width="104" height="56" rx="10" className="fill-surface-container-low" />
          <rect x="248" y="12" width="52" height="8" rx="4" className="fill-outline-variant" />
          <rect x="248" y="30" width="56" height="14" rx="5" className="fill-warning" />
        </g>

        {/* Gráfico de barras */}
        <g transform="translate(20 134)">
          <line x1="0" y1="110" x2="200" y2="110" className="stroke-outline-variant" strokeWidth="1.5" />
          {[52, 78, 64, 96, 72, 104].map((h, i) => (
            <rect key={i} x={8 + i * 32} y={110 - h} width="20" height={h} rx="5" className={i === 5 ? 'fill-secondary' : 'fill-primary'} opacity={i === 5 ? 1 : 0.85} />
          ))}
        </g>

        {/* Lista de familias al día */}
        <g transform="translate(240 134)">
          {[0, 1, 2, 3].map((i) => (
            <g key={i} transform={`translate(0 ${i * 28})`}>
              <circle cx="10" cy="10" r="9" className={i === 3 ? 'fill-warning-container' : 'fill-secondary-container'} />
              <path d={i === 3 ? 'M6 10h8' : 'm5.5 10 3 3 6-6'} fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={i === 3 ? 'stroke-warning' : 'stroke-secondary'} />
              <rect x="28" y="5" width={i % 2 ? 62 : 80} height="10" rx="5" className="fill-surface-container-high" />
            </g>
          ))}
        </g>
      </g>

      {/* Comprobante flotante */}
      <g transform="translate(372 210) rotate(6)">
        <rect width="130" height="160" rx="12" className="fill-surface-container-lowest stroke-outline-variant" strokeWidth="1.5" />
        <rect x="16" y="18" width="60" height="10" rx="5" className="fill-primary" />
        <rect x="16" y="44" width="98" height="8" rx="4" className="fill-surface-container-high" />
        <rect x="16" y="60" width="80" height="8" rx="4" className="fill-surface-container-high" />
        <rect x="16" y="76" width="90" height="8" rx="4" className="fill-surface-container-high" />
        <line x1="16" y1="100" x2="114" y2="100" className="stroke-outline-variant" strokeDasharray="4 4" strokeWidth="1.5" />
        <rect x="16" y="114" width="50" height="14" rx="5" className="fill-secondary" />
        <circle cx="100" cy="128" r="16" className="fill-secondary-container" />
        <path d="m92 128 6 6 10-11" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-secondary" />
      </g>

      {/* Moneda */}
      <g transform="translate(70 300)">
        <circle r="30" className="fill-secondary" />
        <circle r="22" fill="none" className="stroke-on-secondary" strokeWidth="2" opacity="0.6" />
        <text y="7" textAnchor="middle" className="fill-on-secondary" fontSize="22" fontWeight="700" fontFamily="var(--font-display, sans-serif)">$</text>
      </g>
    </svg>
  );
}
