export const brand = {
  name: 'Aev',
  wordmark: 'aev.',
  tagline: 'The art of becoming.',
  mark: 'M2 20 11 3l10 17H2ZM7 20l6-12M11 20l5-8',
};
const icons = {
  Today:
    'M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  Library: 'M4 4v16M8 4v16m4-16v16m3-15 5 14',
  Attention: 'M2 12h5l3-9 4 18 3-9h5',
  Insights: 'M4 20v-6m5 6V8m6 12V4m5 16V10',
  add: 'M5 12h14M12 5v14',
  moon: 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  check: 'm4 12 5 5L20 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2',
  close: 'M6 6l12 12M18 6 6 18',
  logo: brand.mark,
};
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function Landscape() {
  return (
    <svg className="land" aria-hidden="true" viewBox="0 0 600 200" preserveAspectRatio="xMaxYMax slice">
      <circle fill="#e79954" cx="405" cy="90" r="54" />
      {[72, 89, 108].map((r) => (
        <circle key={r} cx="405" cy="90" r={r} fill="none" stroke="#daa879" opacity=".45" />
      ))}
      {['#b6c5ae', '#8bab98', '#548579', '#255950', '#123d38'].map((fill, i) => {
        const d = Array.from({ length: 301 }, (_, j) => {
          const x = j * 2;
          return (
            (j ? 'L' : 'M') +
            x +
            ' ' +
            (210 -
              x * 0.23 +
              i * 19 +
              Math.sin(x / 61 + i * 2) * 24 +
              Math.sin(x / 23 + i) * 6 +
              Math.cos(x / 9) * 2 +
              Math.sin(x * 7) * 1.5)
          );
        }).join('');
        return (
          <g key={fill}>
            <path fill={fill} d={d + 'V240H0Z'} />
            {Array.from({ length: 7 }, (_, k) => (
              <path
                key={k}
                d={d}
                transform={'translate(0 ' + (k * 4 + 3) + ')'}
                fill="none"
                stroke="#fff"
                strokeOpacity=".14"
              />
            ))}
          </g>
        );
      })}
      <path
        d="M272 62q7 0 10 5 3-7 11-8m10-15q6 1 8 5 3-5 9-6m-7 29q6 0 8 4 4-5 9-5"
        fill="none"
        stroke="#34544b"
        strokeWidth="2"
      />
    </svg>
  );
}
