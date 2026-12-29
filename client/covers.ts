// Original vector illustrations for the editable sample.
function svg(body: string) {
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 520" width="640" height="520">' +
        body +
        '</svg>',
    )
  )
}
const repeat = (count: number, draw: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => draw(i)).join('')
const texture =
  '<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".48" numOctaves="3" stitchTiles="stitch"/></filter><rect width="640" height="520" opacity=".115" filter="url(#grain)" style="mix-blend-mode:multiply"/>'
const village = repeat(39, (i) => {
  const x = 330 + i * 8,
    y = 320 - 0.34 * (x - 330) - (i % 5) * 9,
    scale = 0.6 + (i % 4) * 0.23
  return (
    '<g transform="translate(' +
    x +
    ' ' +
    y +
    ') scale(' +
    scale +
    ')"><path d="M0 12 13 7 35 12v21l-15 4L0 32Z" fill="' +
    ['#ffde96', '#fdd6b9', '#fff5cb'][i % 3] +
    '"/><path d="m0 12 18 6 17-6-9-9-17-1Z" fill="' +
    ['#d34932', '#f68c50', '#b55636'][i % 3] +
    '"/><path d="m18 18 17-6v21l-17 4Z" fill="#d29368"/><path d="M7 20v6m18-6v5" stroke="#425b64" stroke-width="3"/></g>'
  )
})
const birds =
  '<g fill="none" stroke="#24384c" stroke-width="2.8" stroke-linecap="round"><path d="M140 127q17-4 24 8 5-15 21-17M183 101q9-3 15 2 5-8 15-9M250 140q9-2 15 5 5-11 15-9"/></g>'
const boat =
  '<path d="M0 16h56l-8 7H10Z" fill="#173952"/><path d="M24 12V-46L3 12Zm4-48v48h23Z" fill="#fff8c8"/><path d="M23 0v-52" stroke="#634839" stroke-width="2"/>'
export const covers = {
  bay: svg(`<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#65afe2"/><stop offset=".61" stop-color="#ffcf9b"/><stop offset="1" stop-color="#ffd987"/></linearGradient><linearGradient id="sea" x2="0" y2="1"><stop stop-color="#6ad0ce"/><stop offset="1" stop-color="#026983"/></linearGradient></defs>
 <rect width="640" height="520" fill="url(#sky)"/>
 <circle cx="404" cy="164" r="75" fill="#fff4bc"/>
 <path d="M0 64q58-7 93 30l87 6-57 6-123-2m251 90 83-19 56 6-113 13M640 90q-82-1-102 44l-108 14 210 6Z" fill="#fff6e1" opacity=".76"/>
 ${birds}<path d="M0 253 89 216l67 5 79 30 73 4 100-35 100-10 132-53v168H0" fill="#819cbe"/>
 <path d="M0 224 85 255l32 25 81 9-92 18H0m283-13 58-40 95-15 87-56 117-29v169Z" fill="#447b94"/>
 <path d="M362 304 403 277l65-29 44-42 86-28 42-55v239Z" fill="#1a6468"/>
 <path d="M0 291h640v229H0z" fill="url(#sea)"/>
 ${repeat(132, (i) => '<path d="M' + ((i * 73) % 635) + ' ' + (295 + ((i * 89) % 219)) + 'h' + (6 + (i % 39)) + 'l-18 2Z" fill="#d5f7de" opacity="' + (0.2 + (i % 5) * 0.08) + '"/>')}
 <path d="M261 295h197l-39 7-104-1 34-3zm51 12h102l-78 3zm19 11 79-2-33 5Z" fill="#ffe3ad"/>
 ${village}
 <path d="m640 268-63 11-81 24-38 24-103 13-49 15 116 8 85 57 133 24Z" fill="#144b52"/>
 <path d="m640 309-103 22-41 26-36-11-74 6-42 7 71 2 98 46 127 2" fill="#407e5b"/>
 <path d="M0 481q135 38 264-40 78-48 181-67l-41-14q96 1 236 62v98H0" fill="#fcce87"/>
 <path d="M0 463Q139 505 264 431q95-47 169-58l-32-10q56-1 126 14" stroke="#fff3d0" stroke-width="7" fill="none"/>
 <g transform="translate(182 364) scale(.77)">${boat}</g><g transform="translate(282 325) scale(.39)">${boat}</g>
 <g fill="#0b4145"><path d="M0 286q76 74 91 151l104 41 56 42H0Zm640 17-43 60-49 56-74 34-63 67h229Z"/>
 ${repeat(32, (i) => '<ellipse cx="' + (i % 2 ? 10 + ((i * 43) % 160) : 510 + ((i * 43) % 145)) + '" cy="' + (401 + ((i * 17) % 125)) + '" rx="' + (19 + (i % 11)) + '" ry="' + (15 + (i % 16)) + '" fill="' + ['#265942', '#123e39', '#38825d', '#1a624e'][i % 4] + '"/>')}
 </g>${texture}`),
  peak: svg(`<rect width="640" height="520" fill="#ffbb85"/><circle cx="222" cy="179" r="106" fill="#ffebbd"/>${birds}
 <path d="m0 285 130-60 72 13 199-153 54 37 52 80 133 40v278H0Z" fill="#c25b4d"/>
 <path d="m401 85-115 94 81-22 15 31 28-47 38 46 10-56Z" fill="#ffe7c0"/>
 <path d="m0 216 120 65 38 4 130 71 181-121 171-43v328H0Z" fill="#823947"/>
 <path d="m0 356 253-24 125 45 262-86v229H0Z" fill="#3a3952"/>
 <path d="m0 443 299-50 341 58v69H0Z" fill="#1d3043"/>
 ${repeat(45, (i) => '<path transform="translate(' + ((i * 73) % 640) + ' ' + (390 + ((i * 43) % 112)) + ') scale(' + (0.4 + (i % 9) * 0.16) + ')" d="M0-80-24-15h9l-18 49h66L15-15h9Z" fill="#1b303b"/>')}${texture}`),
  woods:
    svg(`<rect width="640" height="520" fill="#b7d6b2"/><circle cx="360" cy="160" r="98" fill="#faf3ae"/><path d="M0 223 162 99l68 99 84 23 166-98 160 65v332H0" fill="#5c9983"/>
 <path d="m0 282 180-57 172 49 288-90v336H0Z" fill="#265c5b"/><path d="M0 301h640v219H0z" fill="#78c2b5"/>
 ${repeat(50, (i) => '<path transform="translate(' + ((i * 73) % 640) + ' ' + (295 + Math.sin(i) * 14) + ') scale(' + (0.36 + (i % 9) * 0.14) + ')" d="M0-90-24-20h9l-18 37h66L15-20h9Z" fill="#163f42"/>')}
 <g transform="translate(266 365)">${boat}</g><path d="M0 321q170 26 340 162l300-39v76H0" fill="#153939"/>${texture}`),
  sun: svg(
    `<rect width="640" height="520" fill="#47376a"/><circle cx="317" cy="225" r="147" fill="#ff815f"/><path d="m0 254 203-94 144 98 211-52 83 42v271H0Z" fill="#312d5d"/><path d="M0 300h640v220H0" fill="#6b6cae"/>${repeat(24, (i) => '<path d="M' + (180 + ((i * 23) % 70)) + ' ' + (307 + i * 8) + 'h' + (180 - (i % 6) * 15) + '" stroke="#ffba83" stroke-width="3"/>')}${texture}`,
  ),
  blank: svg(
    '<rect width="640" height="520" fill="#e7eaf0"/><circle cx="430" cy="165" r="53" fill="#acb7cc"/><path d="M0 440 187 194l158 188 95-69 200 183v24H0" fill="#bfc9d8"/>',
  ),
}
