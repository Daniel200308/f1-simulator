/** Original side elevation, painted with the selected constructor's colours. */
export function ConstructorCar({ number, code }: { number: number; code: string }) {
  return (
    <svg viewBox="0 0 1040 250" aria-hidden="true" fill="#090d13">
      <defs>
        <linearGradient id="paint" x2="0" y2="1">
          <stop stopColor="var(--accent)" />
          <stop offset=".27" stopColor="var(--team)" />
          <stop offset=".75" stopColor="var(--team)" />
          <stop offset="1" stopColor="var(--shade)" />
        </linearGradient>
        <linearGradient id="carbon" x2=".15" y2="1">
          <stop stopColor="#58616d" /><stop offset=".35" stopColor="#1b2029" /><stop offset="1" stopColor="#06080d" />
        </linearGradient>
        <radialGradient id="rubber">
          <stop offset=".55" stopColor="#040507" /><stop offset=".72" stopColor="#15181e" />
          <stop offset=".92" stopColor="#080a0e" /><stop offset="1" stopColor="#252a32" />
        </radialGradient>
        <g id="slick">
          <circle r="84" fill="url(#rubber)" stroke="#06070a" strokeWidth="3" />
          <circle r="73" fill="none" stroke="#ee4348" strokeWidth="2.5" />
          <circle r="65" fill="none" stroke="#ee4348" strokeDasharray="32 26 4 8 18 14" strokeWidth="5" />
          <circle r="53" stroke="#565d66" strokeWidth="3" />
          <circle r="47" fill="url(#carbon)" stroke="#070a0e" strokeWidth="3" />
          {Array.from({ length: 14 }, (_, i) => <path key={i} transform={`rotate(${i * 360 / 14})`} d="M-2 -13 L-8 -44 L2 -45 L3 -14Z" fill="#080a0f" stroke="#454c54" strokeWidth=".7" />)}
          <circle r="14" fill="#12161b" stroke="#59616c" strokeWidth="3" />
          <circle r="6" stroke="#b2bac4" strokeWidth="2" />
        </g>
      </defs>
      <ellipse cx="516" cy="230" rx="502" ry="10" opacity=".72" />
      <g stroke="#080910" strokeWidth="5">
        <path d="M173 138 373 188 202 163 M172 140 302 116M813 159 634 100M850 146 655 144M875 151 974 102" />
      </g>
      <path fill="url(#carbon)" d="m886 113 28-94 105-6-36 104-48 25-45 39H214l-4-35 112-23 507-3Z" />
      <path fill="url(#paint)" d="m912 24 104-6-6 20-104 8Zm-7 29 104-9-12 41-103 11Z" />
      <path d="M925 56h62l-18 9h-46Zm-5 16h39l-15 8h-27Z" />
      <path fill="url(#carbon)" d="M235 185h88l-43-38 90-11 65 44 321-35 30 38 160-8-16 25-179 20H238Z" />
      <path fill="url(#paint)" d="M42 188Q55 170 138 149l217-47q28-6 64-4l97 4 20-37 10-32 28-3q44 12 86 39l140 49 42 58-76 12-258 11-93 10-65-36-32-49-174 44-95 37Z" />
      <path fill="var(--shade)" d="m338 135 99-21 91-1 71 16-149 31-24 37-47-11Z" />
      <path fill="url(#carbon)" d="m481 97 39-29 13-2-6 33Zm67-59 21-1 5 12-27 5Z" />
      <path fill="var(--accent)" d="m386 100 29-4 15-13 2-5 11 2-3 15 38 6ZM536 32l17-17 14 1 3 14Z" />
      <path stroke="#13171d" strokeWidth="8" fill="none" d="m420 102 17-31q17-5 60-2l39 26" />
      <path stroke="#838b96" strokeWidth="2" fill="none" d="m432 76q14-14 65-10l36 22" />
      <path fill="#090d12" d="M431 115q42-11 121-8l108 10-123 38-69-8-29-10Z" />
      <path fill="url(#paint)" d="M443 118q87-10 152-5 84 0 180 28l-32 42-209-6-65-27Z" />
      <path d="M427 210q59-6 77-44l170-17 106-16-37 70Z" fill="url(#carbon)" />
      <path d="m440 212 110-43 182-18-96 14-113 31Z" fill="var(--team)" />
      <path d="m504 207 145-35 77-9-63 20Z" fill="var(--accent)" opacity=".7" />
      <path fill="#0e131c" d="M587 62 744 112 626 99Z" />
      <g fill="white" fontFamily="Arial,sans-serif" fontWeight="900" fontStyle="italic">
        <text x="585" y="97" fontSize="40">{number}</text>
        <text x="560" y="148" fontSize="29" letterSpacing="8" fill="#090e17">{code}</text>
        <text x="329" y="129" fontSize="13" letterSpacing="2">PITWALL</text>
      </g>
      <path d="M10 194 100 175l14 32 57 6v9H12Z" fill="url(#carbon)" />
      <path d="M13 200 78 185l20 20-24 11H9Z" fill="url(#paint)" />
      <path d="M4 220h151v6H4Zm216-8h600v9H219Z" />
      <use href="#slick" x="201" y="144" />
      <use href="#slick" x="846" y="144" />
    </svg>
  );
}
