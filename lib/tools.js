// Each entry gets a card on /tools and a page at /tools/<slug>; `mode` picks the
// behaviour in public/javascript/tools.js. `credit` (optional) shows at the bottom of
// the tool's own page. An entry with `href` instead links straight to a standalone app
// (e.g. one living in public/<folder>/) and gets no /tools/<slug> page.
const quickpic = { name: 'quickpic', url: 'https://github.com/Toadsta/quickpic-vic', author: 'Theo Browne', license: 'MIT' };

const tools = [
    {
        slug: 'svg-to-png',
        mode: 'svg',
        title: 'svg to png',
        description: 'Turn SVGs into PNGs, and scale them up while you\'re at it (up to 64×).',
        accept: '.svg,image/svg+xml',
        tags: ['svg', 'png', 'upscale'],
        credit: quickpic,
    },
    {
        slug: 'square-image',
        mode: 'square',
        title: 'square image',
        description: 'Pad any image out to a square on a white or black background.',
        accept: 'image/*',
        tags: ['png', 'jpg', 'webp', 'svg'],
        credit: quickpic,
    },
    {
        slug: 'rounded-corners',
        mode: 'rounded',
        title: 'corner rounder',
        description: 'Round the corners of an image, with a transparent, white or black background.',
        accept: 'image/*',
        tags: ['png', 'jpg', 'webp', 'svg'],
        credit: quickpic,
    },
    {
        slug: 'subscriptions',
        href: '/subs/',
        title: 'subscriptions',
        description: 'Keep track of what you pay for each month. Stays on your device, and installs to your phone\'s home screen.',
        tags: ['pwa', 'offline', 'on-device'],
    },
];

module.exports = { tools };
