import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { handleFallbackApi, verificarResetFallbackPeriodico } from './server/parkingFallback.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PYTHON_HOST = '127.0.0.1';
const PYTHON_PORT = Number(process.env.PYTHON_API_PORT || 8001);
const PYTHON_BASE_URL = `http://${PYTHON_HOST}:${PYTHON_PORT}`;

let pythonProcess: ChildProcess | null = null;
let pythonReady = false;
let pythonUnavailable = false;

function startPythonServer(): void {
  try {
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

    pythonProcess.on('error', (err) => {
      console.warn(`[python] runtime indisponível (${err.message}); operando com fallback Node.js.`);
      pythonUnavailable = true;
      pythonReady = false;
      pythonProcess = null;
    });

    pythonProcess.stdout?.on('data', (chunk: Buffer) => {
      process.stdout.write(`[python] ${chunk.toString()}`);
    });

    pythonProcess.stderr?.on('data', (chunk: Buffer) => {
      process.stderr.write(`[python:err] ${chunk.toString()}`);
    });

    pythonProcess.on('exit', (code) => {
      if (code !== null && code !== 0) {
        console.warn(`[python] encerrado com código ${code}`);
      }
      pythonReady = false;
      pythonProcess = null;
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[python] falha ao iniciar (${msg}); operando com fallback Node.js.`);
    pythonUnavailable = true;
  }
}

async function probePythonLoop(): Promise<void> {
  for (let i = 0; i < 40; i += 1) {
    if (pythonUnavailable) return;
    try {
      const res = await fetch(`${PYTHON_BASE_URL}/health`);
      if (res.ok) {
        pythonReady = true;
        return;
      }
    } catch {
      // Aguarda inicialização do processo Python
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  pythonUnavailable = true;
}

async function fetchDashboardSnapshot(): Promise<Record<string, unknown>> {
  if (pythonReady) {
    try {
      const res = await fetch(`${PYTHON_BASE_URL}/dashboard`);
      if (res.ok) {
        return (await res.json()) as Record<string, unknown>;
      }
    } catch {
      // Fall back below
    }
  }
  const fb = handleFallbackApi('GET', '/api/dashboard', {});
  return (fb.payload as Record<string, unknown>) || {};
}

async function createServer(): Promise<void> {
  startPythonServer();
  // Inicia sondagem em segundo plano sem bloquear app.listen para health check imediato do Cloud Run
  const pythonProbePromise = probePythonLoop();

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      engine: pythonReady ? 'python-3.11' : 'node-fallback',
    });
  });

  app.post('/api/chatbot', async (req: Request, res: Response) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(400).json({
          erro: 'Chave GEMINI_API_KEY não configurada no painel Settings > Secrets para respostas do assistente.',
        });
        return;
      }

      const pergunta = String(req.body?.mensagem ?? '').trim();
      if (!pergunta) {
        res.status(400).json({ erro: 'Digite uma pergunta ou solicitação de aviso.' });
        return;
      }

      const historico = Array.isArray(req.body?.historico) ? req.body.historico.slice(-6) : [];
      const dashboard = await fetchDashboardSnapshot();

      const resumoContexto = {
        metricas: dashboard.metricas,
        tarifa: dashboard.tarifa,
        estadias_ativas: ((dashboard.estadias_ativas as Array<Record<string, unknown>>) ?? []).map(
          (e) => ({
            ticket_codigo: e.ticket_codigo,
            placa: e.placa,
            vaga_codigo: e.vaga_codigo,
            status: e.status,
            eh_vaga_fixa: e.eh_vaga_fixa,
            cliente_nome: e.cliente_nome,
            alerta_vaga_errada: e.alerta_vaga_errada,
            motivo_alerta: e.motivo_alerta,
            minutos_decorridos: e.minutos_decorridos,
            calculo_ast: e.calculo_ast,
          }),
        ),
        clientes: dashboard.clientes ?? [],
        vagas_livres: ((dashboard.vagas as Array<Record<string, unknown>>) ?? [])
          .filter((v) => !v.ocupada)
          .map((v) => ({
            codigo: v.codigo,
            eh_vaga_fixa: v.eh_vaga_fixa,
            vaga_fixa_cliente_nome: v.vaga_fixa_cliente_nome,
          })),
        avisos_recentes: ((dashboard.avisos_chatbot as Array<Record<string, unknown>>) ?? []).slice(0, 10),
      };

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const conversaTxt = historico
        .map((h: { role?: string; texto?: string }) => `${h.role === 'user' ? 'Operador' : 'Chatbot'}: ${h.texto ?? ''}`)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Estado atual do pátio em tempo real:\n${JSON.stringify(resumoContexto, null, 2)}\n\n${
          conversaTxt ? `Histórico recente:\n${conversaTxt}\n\n` : ''
        }Mensagem do operador: ${pergunta}`,
        config: {
          systemInstruction:
            'Você é o Chatbot de Avisos Operacionais do estacionamento PátioRotativo. Responda em português do Brasil de forma objetiva, clara e prática (máximo 4 frases ou lista curta). Use exclusivamente os dados fornecidos no estado atual do pátio (placas, tickets TK-..., vagas fixas, carros em vaga errada, valores em reais, clientes cadastrados e tarifa por fração de horas). Quando houver carro em vaga errada ou entrada errada, destaque a ação recomendada (realocar vaga ou cancelar entrada errada).',
        },
      });

      res.json({
        resposta: response.text ?? 'Não foi possível gerar resposta no momento.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao consultar o assistente Gemini.';
      res.status(500).json({ erro: message });
    }
  });

  app.all('/api/*', async (req: Request, res: Response) => {
    if (!pythonReady && !pythonUnavailable) {
      await Promise.race([
        pythonProbePromise,
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    }

    if (pythonReady) {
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
        res.setHeader(
          'Content-Type',
          upstream.headers.get('content-type') || 'application/json; charset=utf-8',
        );
        res.send(text);
        return;
      } catch {
        pythonReady = false;
      }
    }

    const fb = handleFallbackApi(req.method, req.originalUrl, (req.body as Record<string, unknown>) ?? {});
    res.status(fb.status).json(fb.payload);
  });

  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' || (Boolean(process.env.K_SERVICE) && fs.existsSync(distDir));
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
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

  const resetTimer = setInterval(() => {
    if (!pythonReady) {
      verificarResetFallbackPeriodico();
    }
  }, 15_000);
  resetTimer.unref?.();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`PátioRotativo pronto em http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(resetTimer);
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
