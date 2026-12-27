const ejs = require('ejs');
const fs = require('fs');
const path = require('path');
const { loadContent, loadSingle } = require('./lib/content');
const { errorPages } = require('./lib/errors');
const { getTheme, THEMES } = require('./lib/themes');
const { tools } = require('./lib/tools');

const outDir = path.join(__dirname, 'dist');
const viewsDir = path.join(__dirname, 'views');
const publicDir = path.join(__dirname, 'public');

const assetVersion = process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 8) : String(Date.now());

const settings = loadSingle(path.join(__dirname, 'content/settings.md'));
const theme = getTheme(settings.theme);
const repoName = process.env.GITHUB_REPOSITORY ? process.env.GITHUB_REPOSITORY.split('/')[1] : '';
const basePath = settings.domain ? '' : repoName ? `/${repoName}` : '';
const posts = loadContent(path.join(__dirname, 'content/blog'));
const projects = loadContent(path.join(__dirname, 'content/projects'));
const pinnedPost = posts.find((p) => p.pin === 1);
const pinnedProject = projects.find((p) => p.pin === 1);

const pages = [
    { file: 'index.html', body: 'about', title: 'about', locals: { pinnedPost, pinnedProject } },
    { file: 'about.html', body: 'about', title: 'about', locals: { pinnedPost, pinnedProject } },
    { file: 'blog.html', body: 'blog', title: 'blog', locals: { posts } },
    { file: 'projects.html', body: 'projects', title: 'projects', locals: { projects } },
    { file: 'tools.html', body: 'tools', title: 'tools', locals: { tools } },
    { file: '404.html', body: 'error', title: '404 error', locals: { code: 404, message: 'no such file or directory' } },
];

for (const [code, message] of Object.entries(errorPages)) {
    pages.push({ file: `${code}.html`, body: 'error', title: `${code} error`, locals: { code: Number(code), message } });
}

for (const post of posts) {
    pages.push({ file: `blog/${post.slug}.html`, body: 'blog-post', title: post.title, locals: { post } });
}

for (const project of projects) {
    pages.push({ file: `projects/${project.slug}.html`, body: 'project-detail', title: project.title, locals: { project } });
}

for (const tool of tools.filter((t) => !t.href)) {
    pages.push({ file: `tools/${tool.slug}.html`, body: 'tool-detail', title: tool.title, locals: { tool } });
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const page of pages) {
    const html = ejs.render(
        fs.readFileSync(path.join(viewsDir, 'base.ejs'), 'utf8'),
        { body: page.body, title: page.title, assetVersion, settings, theme, themes: THEMES, basePath, ...(page.locals || {}) },
        { views: [viewsDir], filename: path.join(viewsDir, 'base.ejs') }
    );
    const outPath = path.join(outDir, page.file);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html);
}

fs.cpSync(publicDir, outDir, { recursive: true });

if (settings.domain) {
    fs.writeFileSync(path.join(outDir, 'CNAME'), `${settings.domain}\n`);
}

console.log(`Built ${pages.length} pages to ${outDir}`);
