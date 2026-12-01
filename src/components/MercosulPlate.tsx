import React from 'react';

interface MercosulPlateProps {
  placa: string;
  padrao?: 'Mercosul' | 'Antiga';
  size?: 'sm' | 'md';
}

export const MercosulPlate: React.FC<MercosulPlateProps> = ({
  placa,
  padrao = 'Mercosul',
  size = 'sm',
}) => {
  const texto = (placa || 'ABC1D23').toUpperCase();
  const ehMercosul = padrao === 'Mercosul' && !texto.includes('-');

  if (size === 'sm') {
    return (
      <div
        className={`inline-flex flex-col overflow-hidden rounded border bg-white shadow-xs select-none ${
          ehMercosul ? 'border-slate-300' : 'border-slate-400 bg-slate-100'
        }`}
        style={{ minWidth: '94px' }}
      >
        {ehMercosul ? (
          <div className="flex items-center justify-between bg-[#003399] px-1.5 py-[1px] text-[8px] font-semibold tracking-wider text-white">
            <span>BR</span>
            <span>BRASIL</span>
          </div>
        ) : (
          <div className="flex items-center justify-center bg-slate-300 px-1.5 py-[1px] text-[8px] font-semibold tracking-wider text-slate-700">
            BRASIL
          </div>
        )}
        <div className="px-2 py-0.5 text-center font-mono text-xs font-bold tracking-wider text-slate-900 tabular-nums">
          {texto}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex flex-col overflow-hidden rounded-md border-2 bg-white shadow-xs select-none ${
        ehMercosul ? 'border-slate-800' : 'border-slate-600 bg-slate-100'
      }`}
      style={{ minWidth: '176px' }}
    >
      {ehMercosul ? (
        <div className="flex items-center justify-between bg-[#003399] px-2.5 py-1 text-[10px] font-bold tracking-widest text-white">
          <span>BR</span>
          <span>BRASIL</span>
        </div>
      ) : (
        <div className="flex items-center justify-center bg-slate-300 px-2.5 py-1 text-[10px] font-bold tracking-widest text-slate-800">
          BRASIL · PADRÃO ANTIGO
        </div>
      )}
      <div className="px-4 py-2 text-center font-mono text-xl font-bold tracking-[0.14em] text-slate-950 tabular-nums">
        {texto}
      </div>
    </div>
  );
};
