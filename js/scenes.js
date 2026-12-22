// 顯示器周圍的車廂場景，SVG 手繪。
//
// 座標以 LED 面板左上角為原點，一點 LED = 4 單位。
// 場景左右無限延伸，實際可見範圍由外層的 viewBox 決定。

const FAR = 4000;
const band = (y, h, fill) => `<rect x="${-FAR}" y="${y}" width="${FAR * 2 + 1200}" height="${h}" fill="${fill}"/>`;
const grad = (id, stops, dir = 'x1="0" y1="0" x2="0" y2="1"') =>
  `<linearGradient id="${id}" ${dir}>${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;

const text = (x, y, size, fill, str, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${str}</text>`;

const man = (x, y, s, fill) =>
  `<g transform="translate(${x} ${y}) scale(${s})" fill="${fill}"><circle cx="16" cy="8" r="7.5"/><path d="M5 18h22a4 4 0 0 1 4 4v22h-5V27h-2v53h-7V50h-2v30H8V27H6v17H1V22a4 4 0 0 1 4-4z"/></g>`;
const woman = (x, y, s, fill) =>
  `<g transform="translate(${x} ${y}) scale(${s})" fill="${fill}"><circle cx="16" cy="8" r="7.5"/><path d="M8 18h16l9 24-5 2-6-16 7 27h-8v25h-4V55h-2v25h-4V55H3l7-27-6 16-5-2z"/></g>`;

const wcArrow = (x, y, left, fill) => {
  const d = 'M0 14h30V0l26 22-26 22V30H0z';
  return `<path transform="translate(${x} ${y}) ${left ? 'scale(-1 1) translate(-56 0)' : ''}" d="${d}" fill="${fill}"/>`;
};

/** 兩片拉門：不鏽鋼、中央黑色膠條、圓角窗 */
function steelDoors(cx, y, { steel, seam, sticker }) {
  const win = (x) => `<rect x="${x}" y="${y + 170}" width="330" height="900" rx="70" fill="#15181b"/><rect x="${x + 12}" y="${y + 182}" width="306" height="876" rx="60" fill="url(#glass)"/>`;
  return `
    <rect x="${cx - 640}" y="${y}" width="1280" height="1400" fill="url(#${steel})"/>
    ${win(cx - 460)}${win(cx + 130)}
    <rect x="${cx - 15}" y="${y}" width="30" height="1400" fill="${seam}"/>
    ${sticker ? doorSticker(cx - 500, y + 46, false) + doorSticker(cx + 60, y + 46, true) : ''}`;
}

function doorSticker(x, y, flip) {
  const a = `${text(0, 38, 27, '#e9eaea', '小心門縫夾手', 'font-weight="600"')}${text(0, 66, 17, '#cfd2d3', 'Watch your hands')}`;
  const b = `${text(0, 38, 27, '#e9eaea', '關門時勿強行進出', 'font-weight="600"')}${text(0, 66, 17, '#cfd2d3', 'Please stay clear of closing doors')}`;
  const no = (cx) => `<circle cx="${cx}" cy="42" r="29" fill="#f3f3f1" stroke="#c3262d" stroke-width="7"/><path d="M${cx - 20} 22l40 40" stroke="#c3262d" stroke-width="7"/>`;
  return `<g transform="translate(${x} ${y})"><rect width="440" height="86" rx="43" fill="#4a4b4c"/>${
    flip ? `<g transform="translate(82 0) scale(.92)">${b}</g>${no(44)}` : `<g transform="translate(150 0)">${a}</g>${no(396)}`
  }</g>`;
}

/** 面板左側的狀態燈。EMU900 的燈在字的上方，EMU800 在下方。 */
const statusLabels = (x, fill, lit, above) =>
  ['故障', '電源', '滅屏']
    .map((t, i) => {
      const y = [22, 60, 118][i];
      return `${text(x, y, 13, fill, t)}<circle cx="${x + 13}" cy="${above || i === 2 ? y - 18 : y + 11}" r="4" fill="${i === 1 ? lit : '#2c2f31'}"/>`;
    })
    .join('');

function emu900(w, h, p) {
  const cx = w / 2;
  return {
    top: 250,
    height: 760,
    svg: `
    <defs>${grad('ceil', [[0, '#c9cccb'], [1, '#eef0ef']])}${grad('lintel', [[0, '#565a5e'], [0.16, '#3b3e42'], [0.6, '#303337'], [1, '#26292c']])}
    ${grad('steel', [[0, '#a9a69f'], [0.5, '#c4c1ba'], [1, '#9d9a93']], 'x1="0" y1="0" x2="1" y2="0"')}${grad('glass', [[0, '#1c2126'], [1, '#0d1013']])}
    ${grad('rail', [[0, '#e6e8e7'], [1, '#8d9192']])}</defs>
    ${band(-900, 700, 'url(#ceil)')}
    ${band(-236, 26, '#fbfffe')}
    ${band(-200, 20, 'url(#rail)')}
    ${band(-180, 440, 'url(#lintel)')}
    ${band(260, 1400, '#dcdedd')}
    ${steelDoors(cx, 268, { steel: 'steel', seam: '#1d1f21', sticker: true })}
    ${band(254, 14, '#17191b')}
    ${text(cx - 860, 470, 190, '#8b8f91', p.car, 'font-weight="700" text-anchor="middle"')}
    <rect x="-84" y="-26" width="${w + 114}" height="${h + 52}" rx="12" fill="#08090b" stroke="#6b7074" stroke-width="3"/>
    ${statusLabels(-66, '#b9bdbf', '#3ddc5a', true)}
    <g transform="translate(${w + 90} -32)"><rect width="300" height="176" rx="6" fill="#5f6365"/>${
      p.left ? `${wcArrow(20, 66, true, '#fff')}${woman(118, 36, 1.35, '#fff')}${man(216, 36, 1.35, '#fff')}` : `${woman(26, 36, 1.35, '#fff')}${man(110, 36, 1.35, '#fff')}${wcArrow(218, 66, false, '#fff')}`
    }</g>
    <g transform="translate(${cx - 78} 176)"><rect width="156" height="36" rx="3" fill="#8f9394"/>${text(78, 17, 15, '#111', '燈閃時，本側開門', 'text-anchor="middle" font-weight="700"')}${text(78, 30, 10, '#111', 'The door opens when flashing', 'text-anchor="middle"')}</g>
    <rect class="lamp" x="${cx - 68}" y="243" width="136" height="13" rx="3"/>`,
  };
}

function emu800(w, h, p) {
  const cx = w / 2;
  const lamp = (x) =>
    `<circle cx="${x}" cy="6" r="27" fill="#20302a"/><circle class="lamp" cx="${x}" cy="6" r="20"/>${text(x, 66, 17, '#4b4b49', '燈閃時，本側開門', 'text-anchor="middle"')}${text(x, 84, 11, '#5d5d5a', 'The door opens when flashing', 'text-anchor="middle"')}`;
  return {
    top: 230,
    height: 720,
    svg: `
    <defs>${grad('wall', [[0, '#d5d2cc'], [0.25, '#efede8'], [1, '#dddad4']])}${grad('steel', [[0, '#8f8a82'], [0.5, '#b3aea5'], [1, '#89847c']], 'x1="0" y1="0" x2="1" y2="0"')}${grad('glass', [[0, '#7d94a3'], [1, '#5f6d63']])}</defs>
    ${band(-900, 720, '#e4e2dd')}
    ${band(-190, 12, '#a9a6a0')}
    ${band(-178, 420, 'url(#wall)')}
    ${band(242, 1400, '#e2dfd9')}
    ${steelDoors(cx, 262, { steel: 'steel', seam: '#26282a', sticker: false })}
    ${band(236, 26, '#6d6a65')}
    <rect x="-70" y="-16" width="${w + 86}" height="${h + 32}" rx="7" fill="#1b1a17" stroke="#35332e" stroke-width="3"/>
    ${statusLabels(-58, '#c9c7c1', '#58e04a')}
    ${lamp(-158)}${lamp(w + 118)}
    <circle cx="${w + 118}" cy="188" r="15" fill="#8e1f20"/>${text(w + 90, 193, 12, '#5d5d5a', '故障', 'text-anchor="end"')}
    <g transform="translate(${w + 236} -56)"><rect width="330" height="190" rx="4" fill="#3b3a38"/>${
      p.left ? `${wcArrow(20, 72, true, '#fff')}${woman(130, 40, 1.4, '#f39a9f')}${man(232, 40, 1.4, '#6cc3ea')}` : `${woman(30, 40, 1.4, '#f39a9f')}${man(120, 40, 1.4, '#6cc3ea')}${wcArrow(250, 72, false, '#fff')}`
    }</g>
    ${text(cx - 860, 480, 170, '#a6a39d', p.car, 'font-weight="700" text-anchor="middle"')}`,
  };
}

function emu3000(w, h, p) {
  return {
    top: 230,
    height: 740,
    svg: `
    <defs>${grad('ceil3', [[0, '#d9d3cf'], [0.7, '#f6f0ea'], [1, '#cfc6c4']])}${grad('head', [[0, '#26262b'], [0.2, '#17171b'], [1, '#101013']])}
    ${grad('wall3', [[0, '#a7a09a'], [1, '#c5beb7']])}${grad('glass3', [[0, '#3c4541'], [1, '#1b201f']])}
    <radialGradient id="violet"><stop offset="0" stop-color="#b9a2ff"/><stop offset="1" stop-color="#b9a2ff" stop-opacity="0"/></radialGradient></defs>
    ${band(-900, 840, 'url(#ceil3)')}
    <ellipse cx="-420" cy="-130" rx="560" ry="150" fill="url(#violet)"/><ellipse cx="${w + 520}" cy="-130" rx="560" ry="150" fill="url(#violet)"/>
    ${band(-96, 26, '#e9e4df')}
    ${band(-74, 290, 'url(#head)')}
    ${band(216, 1400, 'url(#wall3)')}
    <rect x="40" y="228" width="1010" height="1400" fill="#8f8983"/><rect x="66" y="250" width="958" height="1400" fill="#c9c5c0"/>
    <rect x="92" y="272" width="900" height="1400" fill="url(#glass3)"/>
    <path d="M430 272l330 130M560 272l370 150" stroke="#e8ecff" stroke-width="9" opacity=".75"/>
    <rect x="640" y="430" width="150" height="190" rx="10" fill="#59605d"/><rect x="520" y="520" width="7" height="700" fill="#626966"/>
    <circle cx="1014" cy="480" r="13" fill="#3a3a3c"/>
    <rect x="1190" y="330" width="46" height="80" rx="4" fill="#e6e1d9"/><circle cx="1213" cy="372" r="13" fill="#1a1a1c"/>
    ${text(-112, 98, 104, '#c9c9cc', p.car, 'text-anchor="middle" font-weight="300"')}
    <rect x="-22" y="-20" width="${w + 74}" height="${h + 40}" rx="4" fill="#0a0a0c" stroke="#2e2e34" stroke-width="3"/>
    ${[['#8b1d20', 18], ['#8bdc3a', 50], ['#26323f', 82], ['#26323f', 108]].map(([c, y]) => `<circle cx="${w + 30}" cy="${y}" r="5" fill="${c}"/>`).join('')}
    <g transform="translate(${w + 130} -12)"><rect width="150" height="152" fill="#0b0b0d" stroke="#2c2c31" stroke-width="3"/>${woman(20, 22, 1.3, '#e9e4ee')}${man(88, 22, 1.3, '#e9e4ee')}</g>
    <rect x="${w + 320}" y="-12" width="130" height="152" fill="#08080a" stroke="#222226" stroke-width="3"/>`,
  };
}

export const SCENES = { EMU900: emu900, EMU800: emu800, EMU3000: emu3000 };
