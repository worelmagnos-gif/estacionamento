import React, { useMemo, useState } from 'react';
import type { BpmnDefinicao, EstadiaItem } from '../types/parking';
import { MercosulPlate } from './MercosulPlate';

interface BpmnDiagramViewProps {
  definicao: BpmnDefinicao;
  tokensPorNo: Record<string, number>;
  estadiasAtivas: EstadiaItem[];
  historicoFinalizadas: EstadiaItem[];
}

function getNodeCenter(node: BpmnDefinicao['nodes'][number]) {
  if (node.tipo === 'task') {
    return { cx: node.x + 76, cy: node.y + 32, w: 152, h: 64 };
  }
  if (node.tipo === 'gateway_xor') {
    return { cx: node.x + 26, cy: node.y + 26, w: 52, h: 52 };
  }
  return { cx: node.x + 20, cy: node.y + 20, w: 40, h: 40 };
}

export const BpmnDiagramView: React.FC<BpmnDiagramViewProps> = ({
  definicao,
  tokensPorNo,
  estadiasAtivas,
  historicoFinalizadas,
}) => {
  const todasEstadias = useMemo(
    () => [...estadiasAtivas, ...historicoFinalizadas],
    [estadiasAtivas, historicoFinalizadas],
  );
  const [estadiaSelecionadaId, setEstadiaSelecionadaId] = useState<string>(
    estadiasAtivas[0]?.id ?? historicoFinalizadas[0]?.id ?? '',
  );

  const estadiaSelecionada = useMemo(
    () => todasEstadias.find((e) => e.id === estadiaSelecionadaId) ?? todasEstadias[0],
    [todasEstadias, estadiaSelecionadaId],
  );

  const nosVisitadosSet = useMemo(() => {
    const s = new Set<string>();
    estadiaSelecionada?.bpmn_historico.forEach((h) => s.add(h.node_id));
    return s;
  }, [estadiaSelecionada]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, BpmnDefinicao['nodes'][number]>();
    definicao.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [definicao.nodes]);

  const laneY: Record<string, { y: number; h: number }> = {
    LANE_PORTARIA: { y: 12, h: 205 },
    LANE_PATIO: { y: 222, h: 135 },
    LANE_CAIXA: { y: 362, h: 155 },
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{definicao.nome}</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Instâncias executáveis BPMN 2.0 sincronizadas com os sistemas SoS e o agregado EstadiaRotativa.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="bpmn-plate-select" className="text-xs font-medium text-slate-600">
            Rastrear placa:
          </label>
          <select
            id="bpmn-plate-select"
            value={estadiaSelecionada?.id ?? ''}
            onChange={(e) => setEstadiaSelecionadaId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-600 focus:outline-none"
          >
            {todasEstadias.map((e) => (
              <option key={e.id} value={e.id}>
                {e.placa} · Vaga {e.vaga_codigo} ({e.status === 'FINALIZADO' ? 'Concluída' : 'Ativa'})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Diagrama SVG BPMN 2.0 */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4">
        <svg viewBox="0 0 1320 530" className="w-full min-w-[960px]" role="img" aria-label="Diagrama BPMN 2.0 do estacionamento">
          <defs>
            <marker
              id="bpmn-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
            </marker>
            <marker
              id="bpmn-arrow-active"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0369a1" />
            </marker>
          </defs>

          {/* Swimlanes */}
          {definicao.lanes.map((lane) => {
            const box = laneY[lane.id];
            return (
              <g key={lane.id}>
                <rect
                  x={10}
                  y={box.y}
                  width={1300}
                  height={box.h}
                  rx={6}
                  fill="#f8fafc"
                  stroke="#cbd5e1"
                  strokeWidth={1}
                />
                <rect
                  x={10}
                  y={box.y}
                  width={26}
                  height={box.h}
                  rx={4}
                  fill="#f1f5f9"
                  stroke="#cbd5e1"
                  strokeWidth={1}
                />
                <text
                  x={27}
                  y={box.y + box.h / 2}
                  textAnchor="middle"
                  transform={`rotate(-90, 27, ${box.y + box.h / 2})`}
                  className="fill-slate-600 text-[10px] font-semibold"
                >
                  {lane.nome}
                </text>
              </g>
            );
          })}

          {/* Sequence Flows */}
          {definicao.flows.map((flow) => {
            const fromNode = nodeMap.get(flow.de);
            const toNode = nodeMap.get(flow.para);
            if (!fromNode || !toNode) return null;

            const a = getNodeCenter(fromNode);
            const b = getNodeCenter(toNode);
            const visited = nosVisitadosSet.has(flow.de) && nosVisitadosSet.has(flow.para);

            let startX = a.cx + a.w / 2;
            let startY = a.cy;
            let endX = b.cx - b.w / 2;
            let endY = b.cy;

            if (Math.abs(a.cx - b.cx) < 40) {
              startX = a.cx;
              startY = a.cy + a.h / 2;
              endX = b.cx;
              endY = b.cy - b.h / 2;
            } else if (b.cy > a.cy + 80) {
              startX = a.cx;
              startY = a.cy + a.h / 2;
              endX = b.cx - b.w / 2;
              endY = b.cy;
            }

            const midX = (startX + endX) / 2;
            const pathD =
              Math.abs(startY - endY) < 4
                ? `M ${startX} ${startY} L ${endX} ${endY}`
                : Math.abs(startX - endX) < 4
                  ? `M ${startX} ${startY} L ${endX} ${endY}`
                  : `M ${startX} ${startY} L ${midX} ${startY} L ${midX} ${endY} L ${endX} ${endY}`;

            return (
              <g key={flow.id}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={visited ? '#0369a1' : '#94a3b8'}
                  strokeWidth={visited ? 2 : 1.5}
                  markerEnd={visited ? 'url(#bpmn-arrow-active)' : 'url(#bpmn-arrow)'}
                />
                {flow.rotulo && (
                  <text
                    x={(startX + endX) / 2}
                    y={(startY + endY) / 2 - 6}
                    textAnchor="middle"
                    className="fill-slate-600 text-[10px] font-semibold"
                  >
                    {flow.rotulo}
                  </text>
                )}
              </g>
            );
          })}

          {/* BPMN Nodes */}
          {definicao.nodes.map((node) => {
            const isCurrent = estadiaSelecionada?.bpmn_node_atual === node.id;
            const isVisited = nosVisitadosSet.has(node.id);
            const tokens = tokensPorNo[node.id] ?? 0;

            if (node.tipo === 'task') {
              return (
                <g key={node.id}>
                  <rect
                    x={node.x}
                    y={node.y}
                    width={152}
                    height={64}
                    rx={10}
                    fill={isCurrent ? '#e0f2fe' : isVisited ? '#f0f9ff' : '#ffffff'}
                    stroke={isCurrent ? '#0284c7' : isVisited ? '#0369a1' : '#64748b'}
                    strokeWidth={isCurrent ? 2.5 : 1.5}
                  />
                  <text
                    x={node.x + 76}
                    y={node.y + 28}
                    textAnchor="middle"
                    className="fill-slate-900 text-[11px] font-semibold"
                  >
                    {node.nome.length > 22 ? node.nome.slice(0, 22) : node.nome}
                  </text>
                  {node.nome.length > 22 && (
                    <text
                      x={node.x + 76}
                      y={node.y + 42}
                      textAnchor="middle"
                      className="fill-slate-900 text-[11px] font-semibold"
                    >
                      {node.nome.slice(22).trim()}
                    </text>
                  )}
                  {node.sistema_sos && (
                    <text
                      x={node.x + 76}
                      y={node.y + 56}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[9px] font-medium"
                    >
                      SoS · {node.sistema_sos}
                    </text>
                  )}
                  {tokens > 0 && (
                    <g>
                      <rect
                        x={node.x + 126}
                        y={node.y - 9}
                        width={26}
                        height={18}
                        rx={4}
                        fill="#0f172a"
                      />
                      <text
                        x={node.x + 139}
                        y={node.y + 3}
                        textAnchor="middle"
                        className="fill-white font-mono text-[10px] font-bold"
                      >
                        {tokens}
                      </text>
                    </g>
                  )}
                </g>
              );
            }

            if (node.tipo === 'gateway_xor') {
              const cx = node.x + 26;
              const cy = node.y + 26;
              return (
                <g key={node.id}>
                  <polygon
                    points={`${cx},${node.y} ${node.x + 52},${cy} ${cx},${node.y + 52} ${node.x},${cy}`}
                    fill={isVisited ? '#fef3c7' : '#ffffff'}
                    stroke={isVisited ? '#b45309' : '#64748b'}
                    strokeWidth={1.75}
                  />
                  <text
                    x={cx}
                    y={cy + 5}
                    textAnchor="middle"
                    className="fill-slate-800 text-[16px] font-bold"
                  >
                    ×
                  </text>
                  <text
                    x={cx}
                    y={node.y - 8}
                    textAnchor="middle"
                    className="fill-slate-700 text-[10px] font-medium"
                  >
                    {node.nome}
                  </text>
                </g>
              );
            }

            const cx = node.x + 20;
            const cy = node.y + 20;
            const isEnd = node.tipo.startsWith('end_event');
            return (
              <g key={node.id}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={18}
                  fill={isCurrent ? '#dcfce7' : '#ffffff'}
                  stroke={
                    node.tipo === 'end_event_error'
                      ? '#dc2626'
                      : isEnd
                        ? '#0f172a'
                        : '#0369a1'
                  }
                  strokeWidth={isEnd ? 3.5 : 1.75}
                />
                <text
                  x={cx}
                  y={node.y + 54}
                  textAnchor="middle"
                  className="fill-slate-700 text-[10px] font-medium"
                >
                  {node.nome}
                </text>
                {tokens > 0 && isEnd && (
                  <g>
                    <rect x={cx + 8} y={node.y - 8} width={24} height={18} rx={4} fill="#16a34a" />
                    <text
                      x={cx + 20}
                      y={node.y + 4}
                      textAnchor="middle"
                      className="fill-white font-mono text-[10px] font-bold"
                    >
                      {tokens}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Trilha da instância selecionada */}
      {estadiaSelecionada && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-4">
              <MercosulPlate
                placa={estadiaSelecionada.placa}
                padrao={estadiaSelecionada.padrao_placa}
                size="sm"
              />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Trilha BPMN da Instância · Vaga {estadiaSelecionada.vaga_codigo}
                </div>
                <div className="text-xs text-slate-500">
                  Nó atual: <span className="font-mono font-medium text-sky-800">{estadiaSelecionada.bpmn_node_atual}</span>
                </div>
              </div>
            </div>
            <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {estadiaSelecionada.calculo_ast.valor_brl}
            </div>
          </div>

          <ol className="mt-4 divide-y divide-slate-100">
            {estadiaSelecionada.bpmn_historico.map((item, idx) => (
              <li key={`${item.node_id}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-slate-400 tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="font-mono font-medium text-slate-800">{item.node_id}</span>
                  <span className="text-slate-600">{item.evento}</span>
                </div>
                <span className="font-mono text-slate-400 tabular-nums">
                  {new Date(item.timestamp).toLocaleTimeString('pt-BR')}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
};
