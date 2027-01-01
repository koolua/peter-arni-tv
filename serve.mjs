// Tiny static server for testing on the PC: node serve.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('./app/', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.txt': 'text/plain' };

createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.join(root, name.endsWith('/') ? name + 'index.html' : name);
    if (!file.startsWith(root)) throw new Error('outside app folder');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(5180, '127.0.0.1', () => console.log('Cat TV: http://localhost:5180'));
