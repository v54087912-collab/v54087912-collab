import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');

const PORT = 4173;

function buildColumn(config, mode) {
  const bg = mode === 'dark' ? '#0d1117' : '#ffffff';
  const border = mode === 'dark' ? '#30363d' : '#d0d7de';
  const fg = mode === 'dark' ? '#e6edf3' : '#1f2328';
  const projRows = [];
  for (let i = 0; i < config.projects.length; i += 2) {
    const pair = config.projects
      .slice(i, i + 2)
      .map((p, j) => `<a href="${p.url}" target="_blank" style="width:49%;display:inline-block;"><img src="/profile/cards/project-${i + j}-${mode}.svg" alt="${p.name}" style="width:100%;"></a>`)
      .join('\n');
    projRows.push(`<div style="display:flex;justify-content:space-between;gap:12px;margin:10px 0;">${pair}</div>`);
  }
  const links = config.links
    .map((l, idx) => `<a href="${l.url}" target="_blank" style="width:23.5%;display:inline-block;"><img src="/profile/cards/link-${idx}-${mode}.svg" alt="${l.label}" style="width:100%;"></a>`)
    .join('\n');

  return `
    <div style="background:${bg};color:${fg};border:1px solid ${border};border-radius:12px;padding:24px;max-width:896px;margin:0 auto 32px;">
      <h2 style="margin:0 0 16px;font-family:monospace;font-size:14px;opacity:0.7;">${mode.toUpperCase()} MODE PREVIEW (GitHub README width: 896px)</h2>
      <img src="/profile/cards/header-${mode}.svg" style="width:100%;margin-bottom:10px;">
      <img src="/profile/cards/about-${mode}.svg" style="width:100%;margin-bottom:10px;">
      <img src="/profile/cards/stack-${mode}.svg" style="width:100%;margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;gap:12px;margin:10px 0;">
        <img src="/profile/cards/stats-${mode}.svg" style="width:49%;">
        <img src="/profile/cards/languages-${mode}.svg" style="width:49%;">
      </div>
      <img src="/profile/cards/streak-${mode}.svg" style="width:100%;margin:10px 0;">
      <img src="/profile/cards/projects-heading-${mode}.svg" style="width:100%;margin:10px 0;">
      ${projRows.join('\n')}
      <div style="display:flex;justify-content:space-between;gap:12px;margin:12px 0;">${links}</div>
      <img src="/profile/cards/footer-${mode}.svg" style="width:100%;margin-top:10px;">
    </div>
  `;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/') {
      const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
      const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>GitHub Profile Cards Preview</title></head>
<body style="margin:0;padding:24px;background:#161b22;font-family:system-ui,sans-serif;">
  ${buildColumn(config, 'dark')}
  ${buildColumn(config, 'light')}
</body>
</html>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    const safeRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(rootDir, safeRel);
    if (!filePath.startsWith(rootDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    const mime = ext === '.svg' ? 'image/svg+xml' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, () => {
  console.log(`Preview running at http://localhost:${PORT}`);
});
