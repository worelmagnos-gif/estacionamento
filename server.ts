import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PYTHON_HOST = '127.0.0.1';
const PYTHON_PORT = Number(process.env.PYTHON_API_PORT || 8001);
const PYTHON_BASE_URL = `http://${PYTHON_HOST}:${PYTHON_PORT}`;

let pythonProcess: ChildProcess | null = null;

function startPythonServer(): void {
  pythonProcess = spawn('python3', ['-m', 'python_app.interfaces.http_server'], {
    cwd: __dirname,
    env: {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PYTHON_API_HOST: PYTHON_HOST,
      PYTHON_API_PORT: String(PYTHON_PORT),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  pythonProcess.stdout?.on('data', (chunk: Buffer) => {
    process.stdout.write(`[python] ${chunk.toString()}`);
  });

  pythonProcess.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(`[python:err] ${chunk.toString()}`);
  });

  pythonProcess.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[python] encerrado com código ${code}`);
    }
    pythonProcess = null;
  });
}

async function waitForPythonReady(maxAttempts = 40): Promise<void> {
  for (let i = 0; i < maxAttempts; i += 1) {
    try {
      const res = await fetch(`${PYTHON_BASE_URL}/health`);
      if (res.ok) {
        return;
      }
    } catch {
      // Aguarda o processo Python subir
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('Serviço Python DDD/BPMN/SoS/AST não respondeu a tempo.');
}

async function createServer(): Promise<void> {
  startPythonServer();
  await waitForPythonReady();

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.all('/api/*', async (req: Request, res: Response) => {
    const targetPath = req.originalUrl.replace(/^\/api/, '') || '/';
    const targetUrl = `${PYTHON_BASE_URL}${targetPath}`;

    try {
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers: {
          'Content-Type': 'application/json',
        },
        body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
      });

      const text = await upstream.text();
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
      res.send(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha de comunicação com backend Python';
      res.status(502).json({ erro: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build não encontrado.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`PátioRotativo pronto em http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    if (pythonProcess) {
      pythonProcess.kill('SIGTERM');
    }
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

createServer().catch((err) => {
  console.error('Erro fatal ao iniciar servidor:', err);
  if (pythonProcess) {
    pythonProcess.kill('SIGTERM');
  }
  process.exit(1);
});
