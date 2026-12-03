import React, { useMemo } from 'react';

/**
 * Fio de luzes de Natal no topo — par das Bandeirinhas de São João, só que
 * mais baixo (18px) e PARADO: luz piscando o dia inteiro na tela de trabalho
 * cansa, e movimento contínuo por mais de 5s pediria um botão de pausa. Sem
 * animação, o `prefers-reduced-motion` já está atendido de saída.
 * Puro enfeite: aria-hidden, pointer-events-none, no-print. Cai sobre o
 * respiro do topo (padding da página e margem do logo), sem cobrir texto.
 */
const CORES = ['#E6C36A', '#B8423A', '#F3E3B5', '#2F6B52'];
/* ⚠️ Fio em tom médio: o escuro (#3D4A44) sumia na barra verde-pinho do
   celular (1,5:1). Este mede 3,8:1 sobre o pinho (#12302A) e 3,2:1 sobre o
   chão (#ECEDF0) — passa os 3:1 de elemento gráfico nos dois fundos. */
const FIO = '#7D8780';
/* Sem lâmpada antes de 132px: no celular ali ficam o botão de menu e o logo
   (a lâmpada encostava na borda do logo). No notebook o menu cobre essa faixa. */
const INICIO_LUZES = 132;
const PERIODO = 72, AMP = 4, BASE = 2.5, TOTAL = 2800, ESPACO = 36;
const yFio = (x: number) => BASE + AMP * Math.sin(Math.PI * ((x % PERIODO) / PERIODO));

export const LuzesNatal: React.FC = () => {
  const { path, luzes } = useMemo(() => {
    let d = `M0,${yFio(0).toFixed(1)}`;
    for (let x = 6; x <= TOTAL; x += 6) d += ` L${x},${yFio(x).toFixed(1)}`;
    const ls: { x: number; y: number; i: number }[] = [];
    for (let x = INICIO_LUZES, i = 0; x <= TOTAL; x += ESPACO, i++) ls.push({ x, y: yFio(x), i });
    return { path: d, luzes: ls };
  }, []);

  return (
    <div aria-hidden className="absolute top-0 left-0 right-0 z-40 pointer-events-none no-print" style={{ lineHeight: 0 }}>
      <svg width="100%" height="18" style={{ display: 'block' }}>
        <path d={path} fill="none" stroke={FIO} strokeWidth="1.4" strokeLinejoin="round" />
        {luzes.map(({ x, y, i }) => (
          <g key={i} transform={`translate(${x},${y.toFixed(1)})`}>
            <rect x="-1.6" y="0" width="3.2" height="3" fill={FIO} />
            <ellipse cx="0" cy="6.5" rx="2.6" ry="3.8" fill={CORES[i % CORES.length]} stroke="#000" strokeOpacity="0.18" strokeWidth="0.6" />
          </g>
        ))}
      </svg>
    </div>
  );
};
